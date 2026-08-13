/**
 * Tests for pure shared utilities: @ command parser, conversation param builder,
 * and model capabilities helpers.
 */
import { describe, it, expect } from 'vitest';
import {
  parseAllAtCommands,
  extractAtPaths,
  hasAtReferences,
  reconstructQuery,
} from '@/common/chat/atCommandParser';
import {
  getConversationTypeForBackend,
  buildAgentConversationParams,
} from '@/common/utils/buildAgentConversationParams';
import {
  getBaseModelName,
  hasSpecificModelCapability,
} from '@/common/utils/modelCapabilities';

describe('atCommandParser', () => {
  it('parses simple text without @', () => {
    expect(parseAllAtCommands('hello world')).toEqual([{ type: 'text', content: 'hello world' }]);
  });

  it('parses a single @path', () => {
    expect(parseAllAtCommands('@file.txt')).toEqual([{ type: 'atPath', content: 'file.txt' }]);
  });

  it('parses text mixed with @paths', () => {
    const parts = parseAllAtCommands('see @file.txt and @dir/path now');
    expect(parts).toEqual([
      { type: 'text', content: 'see ' },
      { type: 'atPath', content: 'file.txt' },
      { type: 'text', content: ' and ' },
      { type: 'atPath', content: 'dir/path' },
      { type: 'text', content: ' now' },
    ]);
  });

  it('handles escaped spaces in paths', () => {
    expect(parseAllAtCommands('@my\\ file.txt')).toEqual([
      { type: 'atPath', content: 'my file.txt' },
    ]);
  });

  it('terminates path at punctuation followed by space', () => {
    const parts = parseAllAtCommands('@file.txt. Next');
    expect(parts[0]).toEqual({ type: 'atPath', content: 'file.txt' });
    expect(parts[parts.length - 1].content).toContain('Next');
  });

  it('keeps file extensions with dots', () => {
    expect(parseAllAtCommands('@a.b.c')).toEqual([{ type: 'atPath', content: 'a.b.c' }]);
  });

  it('filters empty text parts', () => {
    expect(parseAllAtCommands('@a @b')).toEqual([
      { type: 'atPath', content: 'a' },
      { type: 'atPath', content: 'b' },
    ]);
  });

  it('extractAtPaths returns only paths', () => {
    expect(extractAtPaths('open @x.ts and @y.ts please')).toEqual(['x.ts', 'y.ts']);
  });

  it('extractAtPaths returns empty for no references', () => {
    expect(extractAtPaths('no refs here')).toEqual([]);
  });

  it('hasAtReferences detects references', () => {
    expect(hasAtReferences('use @config.json')).toBe(true);
    expect(hasAtReferences('plain text')).toBe(false);
  });

  it('reconstructQuery rebuilds the original', () => {
    const original = 'see @file.txt and @dir/path now';
    const parts = parseAllAtCommands(original);
    expect(reconstructQuery(parts)).toBe('see @file.txt and @dir/path now');
  });

  it('reconstructQuery applies a path replacer', () => {
    const parts = parseAllAtCommands('@old.txt');
    expect(reconstructQuery(parts, (p) => 'new-' + p)).toBe('new-old.txt');
  });

  it('handles empty input', () => {
    expect(parseAllAtCommands('')).toEqual([]);
    expect(extractAtPaths('')).toEqual([]);
  });
});

describe('buildAgentConversationParams', () => {
  const model = { id: 'gpt-4o', provider: 'openai' } as never;

  it('maps backend to conversation type', () => {
    expect(getConversationTypeForBackend('employee1')).toBe('employee1');
    expect(getConversationTypeForBackend('aionrs')).toBe('aionrs');
    expect(getConversationTypeForBackend('openclaw')).toBe('openclaw-gateway');
    expect(getConversationTypeForBackend('nanobot')).toBe('nanobot');
    expect(getConversationTypeForBackend('remote')).toBe('remote');
    expect(getConversationTypeForBackend('unknown-x')).toBe('acp');
  });

  it('builds basic params for employee1 backend', () => {
    const p = buildAgentConversationParams({
      backend: 'employee1',
      name: 'Chat',
      workspace: '/tmp/ws',
      model,
    });
    expect(p.type).toBe('employee1');
    expect(p.name).toBe('Chat');
    expect(p.extra.workspace).toBe('/tmp/ws');
    expect(p.extra.custom_workspace).toBe(true);
  });

  it('builds acp params with agent info', () => {
    const p = buildAgentConversationParams({
      backend: 'acp',
      name: 'Agent',
      workspace: '/ws',
      model,
      agent_id: 'a1',
      cli_path: '/bin/cli',
      custom_agent_id: 'ca1',
    });
    expect(p.type).toBe('acp');
    expect(p.extra.backend).toBe('acp');
    expect(p.extra.agent_id).toBe('a1');
    expect(p.extra.cli_path).toBe('/bin/cli');
    expect(p.extra.custom_agent_id).toBe('ca1');
  });

  it('builds remote params', () => {
    const p = buildAgentConversationParams({
      backend: 'remote',
      name: 'Remote',
      workspace: '/ws',
      model,
      custom_agent_id: 'ra1',
    });
    expect(p.type).toBe('remote');
    expect(p.extra.remote_agent_id).toBe('ra1');
  });

  it('builds openclaw params', () => {
    const p = buildAgentConversationParams({
      backend: 'openclaw-gateway',
      name: 'OC',
      workspace: '/ws',
      model,
      cli_path: '/bin/oc',
    });
    expect(p.type).toBe('openclaw-gateway');
    expect(p.extra.gateway).toEqual({ cli_path: '/bin/oc' });
    expect(p.extra.agent_name).toBe('OC');
  });

  it('handles preset resources', () => {
    const p = buildAgentConversationParams({
      backend: 'acp',
      name: 'P',
      workspace: '/ws',
      model,
      is_preset: true,
      preset_agent_type: 'acp',
      preset_resources: {
        rules: 'be strict',
        enabled_skills: ['s1', 's2'],
        exclude_auto_inject_skills: ['s3'],
      },
    });
    expect(p.extra.preset_enabled_skills).toEqual(['s1', 's2']);
    expect(p.extra.exclude_auto_inject_skills).toEqual(['s3']);
    expect(p.extra.preset_context).toBe('be strict');
    expect(p.extra.backend).toBe('acp');
  });

  it('includes session mode and current model', () => {
    const p = buildAgentConversationParams({
      backend: 'employee1',
      name: 'C',
      workspace: '/ws',
      model,
      session_mode: 'multi-agent',
      current_model_id: 'gpt-4o',
    });
    expect(p.extra.session_mode).toBe('multi-agent');
    expect(p.extra.current_model_id).toBe('gpt-4o');
  });
});

describe('modelCapabilities', () => {
  it('getBaseModelName normalizes and sanitizes model names', () => {
    expect(getBaseModelName('GPT-4o')).toBe('gpt-4o');
    expect(getBaseModelName('claude-sonnet-4-20250514')).toBe('claude-sonnet-4-20250514');
    expect(getBaseModelName('My.Model v2')).toBe('my.model-v2');
  });

  it('hasSpecificModelCapability matches known patterns', () => {
    expect(hasSpecificModelCapability({} as never, 'gpt-4o', 'vision')).toBe(true);
    expect(hasSpecificModelCapability({} as never, 'text-model-x', 'vision')).toBeUndefined();
  });

  it('hasSpecificModelCapability respects exclusions', () => {
    expect(hasSpecificModelCapability({} as never, 'dall-e-3', 'image_generation')).toBe(true);
    expect(hasSpecificModelCapability({} as never, 'dall-e-3', 'function_calling')).toBe(false);
  });
});
