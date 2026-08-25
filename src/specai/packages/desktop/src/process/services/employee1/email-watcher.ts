/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * EmailWatcher — periodic new-mail detection for the email assistant (REQ-004).
 *
 * Polls the INBOX through the EmailService MCP client every `intervalMs`
 * (default 15 min) and reports mails whose UID is newer than the last seen
 * watermark. The watermark is persisted to a small JSON file under the data
 * path so a restart does not re-notify old mails.
 *
 * First run establishes a baseline silently (a freshly configured mailbox may
 * already hold hundreds of old mails — notifying on all of them would spam the
 * user). Only mails arriving after the baseline trigger the callback.
 *
 * This is the "cron 兜底" fallback of REQ-004; a real-time IMAP IDLE watcher /
 * webhook (and WeChat push via Heimdallr) can be layered on later without
 * changing this contract.
 */

import * as fs from 'fs';
import * as path from 'path';
import { getDataPath } from '@process/utils/utils';
import type { EmailService, EmailMessageSummary } from './email-service';

const DEFAULT_INTERVAL_MS = 15 * 60 * 1000;
const DEFAULT_LIMIT = 20;
const STATE_FILE = 'email-watcher-state.json';

export interface EmailWatcherOptions {
  email: EmailService;
  /** Poll interval in ms. Default 15 minutes (REQ-004). */
  intervalMs?: number;
  /** How many recent mails to fetch per poll. Default 20. */
  limit?: number;
  /** Watermark state file path. Defaults to <dataPath>/email-watcher-state.json. */
  stateFile?: string;
  /** Called with the newly arrived mails (newest first). */
  onNewMails: (mails: EmailMessageSummary[]) => void;
  /** Optional logger (tests pass a spy; default console.warn). */
  log?: (msg: string) => void;
  /** Optional gate: when provided and falsy, the poll is skipped silently
   *  (e.g. credentials not yet configured). */
  isConfigured?: () => boolean;
}

interface WatcherState {
  /** Last seen UID watermark (IMAP UIDs are per-folder monotonic). */
  lastUid?: number | string;
  /** Fallback watermark when UIDs are not comparable. */
  lastDate?: string;
}

export class EmailWatcher {
  private readonly email: EmailService;
  private readonly intervalMs: number;
  private readonly limit: number;
  private readonly stateFile: string;
  private readonly onNewMails: (mails: EmailMessageSummary[]) => void;
  private readonly log: (msg: string) => void;
  private readonly isConfigured?: () => boolean;

  private timer: ReturnType<typeof setInterval> | null = null;
  private checking = false;
  private state: WatcherState = {};

  constructor(opts: EmailWatcherOptions) {
    this.email = opts.email;
    this.intervalMs = opts.intervalMs ?? DEFAULT_INTERVAL_MS;
    this.limit = opts.limit ?? DEFAULT_LIMIT;
    this.stateFile = opts.stateFile ?? path.join(getDataPath(), STATE_FILE);
    this.onNewMails = opts.onNewMails;
    this.log = opts.log ?? ((msg) => console.warn('[EmailWatcher]', msg));
    this.isConfigured = opts.isConfigured;
    this.loadState();
  }

  /** Start the poll loop (idempotent). */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.checkOnce();
    }, this.intervalMs);
    // Fire once immediately so new mail is caught shortly after startup.
    void this.checkOnce();
  }

  /** Stop the poll loop (idempotent). */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Whether the watcher loop is running. */
  get running(): boolean {
    return this.timer !== null;
  }

  /**
   * Run a single detection pass. Safe to call concurrently (a running check
   * is not re-entered). Exposed for tests.
   */
  async checkOnce(): Promise<void> {
    if (this.checking) return;
    if (this.isConfigured && !this.isConfigured()) return;
    this.checking = true;
    try {
      let mails: EmailMessageSummary[];
      try {
        mails = await this.email.listMessages('INBOX', this.limit);
      } catch (err) {
        this.log(`listMessages failed: ${err instanceof Error ? err.message : String(err)}`);
        return;
      }
      if (!Array.isArray(mails) || mails.length === 0) return;

      const newMails = this.detectNew(mails);
      this.advanceWatermark(mails);
      this.saveState();
      if (newMails.length > 0) {
        this.onNewMails(newMails);
      }
    } finally {
      this.checking = false;
    }
  }

  /**
   * Mails newer than the watermark. With no watermark yet (first run) the
   * current mailbox is the baseline — nothing is reported.
   */
  private detectNew(mails: EmailMessageSummary[]): EmailMessageSummary[] {
    if (this.state.lastUid === undefined && this.state.lastDate === undefined) {
      return [];
    }
    return mails.filter((m) => this.isNewerThanWatermark(m));
  }

  private isNewerThanWatermark(m: EmailMessageSummary): boolean {
    if (this.state.lastUid !== undefined) {
      const a = Number(this.state.lastUid);
      const b = Number(m.uid);
      if (Number.isFinite(a) && Number.isFinite(b)) {
        return b > a;
      }
      // Non-numeric UIDs: fall back to date comparison below.
    }
    if (this.state.lastDate && typeof m.date === 'string') {
      return m.date > this.state.lastDate;
    }
    // No comparable watermark — treat as baseline (not new).
    return false;
  }

  /** Advance the watermark to the newest mail seen. */
  private advanceWatermark(mails: EmailMessageSummary[]): void {
    let maxUid = this.state.lastUid;
    let maxDate = this.state.lastDate;
    for (const m of mails) {
      const uidNum = Number(m.uid);
      const curNum = Number(maxUid);
      if (m.uid !== undefined && m.uid !== null && m.uid !== '') {
        if (Number.isFinite(uidNum) && Number.isFinite(curNum)) {
          if (maxUid === undefined || uidNum > curNum) maxUid = m.uid;
        } else if (maxUid === undefined) {
          maxUid = m.uid;
        }
      }
      if (typeof m.date === 'string' && (maxDate === undefined || m.date > maxDate)) {
        maxDate = m.date;
      }
    }
    this.state.lastUid = maxUid;
    this.state.lastDate = maxDate;
  }

  private loadState(): void {
    try {
      if (fs.existsSync(this.stateFile)) {
        const raw = fs.readFileSync(this.stateFile, 'utf8');
        const parsed = JSON.parse(raw) as WatcherState;
        if (parsed && typeof parsed === 'object') {
          this.state = {
            lastUid: parsed.lastUid,
            lastDate: typeof parsed.lastDate === 'string' ? parsed.lastDate : undefined,
          };
        }
      }
    } catch (err) {
      this.log(`loadState failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private saveState(): void {
    try {
      fs.mkdirSync(path.dirname(this.stateFile), { recursive: true });
      fs.writeFileSync(this.stateFile, JSON.stringify(this.state), 'utf8');
    } catch (err) {
      this.log(`saveState failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
