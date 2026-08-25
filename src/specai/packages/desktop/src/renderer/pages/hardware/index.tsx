/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { Button, Empty, Modal, Message, Radio, Input } from '@arco-design/web-react';
import { Bluetooth, Wifi, Plus, Delete } from '@icon-park/react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ipcBridge } from '@/common';
import type { HardwareScanResult } from '@/common/adapter/ipcBridge';
import styles from './index.module.css';

type DeviceType = 'bluetooth' | 'wifi';

interface HardwareDevice {
  id: string;
  name: string;
  type: DeviceType;
  address: string;
  createdAt: number;
}

const STORAGE_KEY = 'specai_hardware_devices';

function loadDevices(): HardwareDevice[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as HardwareDevice[]) : [];
  } catch {
    return [];
  }
}

function formatDate(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: '2-digit', day: '2-digit' });
}

const HardwarePage: React.FC = () => {
  const { t } = useTranslation();
  const [devices, setDevices] = useState<HardwareDevice[]>(() => loadDevices());
  const [modalOpen, setModalOpen] = useState(false);
  const [type, setType] = useState<DeviceType>('bluetooth');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanHint, setScanHint] = useState<string | null>(null);
  const [scanResults, setScanResults] = useState<HardwareScanResult[]>([]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(devices));
    } catch {
      // ignore storage errors
    }
  }, [devices]);

  const devicesByType = useMemo(
    () => ({
      bluetooth: devices.filter((d) => d.type === 'bluetooth'),
      wifi: devices.filter((d) => d.type === 'wifi'),
    }),
    [devices]
  );

  const handleAdd = useCallback(() => {
    if (!name.trim()) {
      Message.warning(t('hardware.deviceName') + ' ' + t('common.required', { defaultValue: 'required' }));
      return;
    }
    if (!address.trim()) {
      Message.warning(t('hardware.deviceAddress') + ' ' + t('common.required', { defaultValue: 'required' }));
      return;
    }
    const device: HardwareDevice = {
      id: `${type}-${Date.now()}-${Math.round(Math.random() * 1e6)}`,
      name: name.trim(),
      type,
      address: address.trim(),
      createdAt: Date.now(),
    };
    setDevices((prev) => [device, ...prev]);
    setModalOpen(false);
    setName('');
    setAddress('');
    setScanHint(null);
    setScanResults([]);
    Message.success(t('hardware.addSuccess'));
  }, [address, name, t, type]);

  const handleRemove = useCallback(
    (id: string) => {
      Modal.confirm({
        title: t('hardware.removeConfirm'),
        onOk: () => {
          setDevices((prev) => prev.filter((d) => d.id !== id));
          Message.success(t('hardware.removeSuccess'));
        },
      });
    },
    [t]
  );

  const handleScan = useCallback(async () => {
    setScanning(true);
    setScanHint(null);
    setScanResults([]);

    // Bluetooth: prefer the Web Bluetooth API when the environment supports
    // it, otherwise fall back to the main-process scan (paired devices).
    if (type === 'bluetooth') {
      const nav = navigator as Navigator & { bluetooth?: { requestDevice: (o: unknown) => Promise<{ name?: string; id?: string }> } };
      if (nav.bluetooth) {
        try {
          const device = await nav.bluetooth.requestDevice({
            acceptAllDevices: true,
            optionalServices: [],
          });
          if (device?.name) setName(device.name);
          if (device?.id) setAddress(device.id);
          setScanning(false);
          return;
        } catch (error) {
          setScanHint(String(error instanceof Error ? error.message : error));
        }
      }
    }

    // Main-process real scan (system commands).
    try {
      const results =
        type === 'wifi'
          ? await ipcBridge.hardware.scanWifi.invoke()
          : await ipcBridge.hardware.scanBluetooth.invoke();
      if (Array.isArray(results) && results.length > 0) {
        setScanResults(results);
      } else {
        setScanHint(t('hardware.scanUnsupported'));
      }
    } catch (error) {
      setScanHint(String(error instanceof Error ? error.message : error));
    } finally {
      setScanning(false);
    }
  }, [t, type]);

  const handlePickScanResult = useCallback((device: HardwareScanResult) => {
    setName(device.name);
    setAddress(device.address || device.name);
    if (device.type === 'bluetooth' || device.type === 'wifi') setType(device.type);
  }, []);

  const renderDeviceCard = (device: HardwareDevice) => (
    <div key={device.id} className={styles.card}>
      <div className={styles.cardIcon}>
        {device.type === 'bluetooth' ? (
          <Bluetooth theme='outline' size='22' fill='currentColor' />
        ) : (
          <Wifi theme='outline' size='22' fill='currentColor' />
        )}
      </div>
      <div className={styles.cardBody}>
        <div className={styles.cardTitleRow}>
          <span className={styles.cardName}>{device.name}</span>
          <span className={styles.cardTag}>{t(`hardware.type${device.type === 'bluetooth' ? 'Bluetooth' : 'Wifi'}`)}</span>
        </div>
        <div className={styles.cardMeta}>{device.address}</div>
        <div className={styles.cardMeta}>
          {t('hardware.addedAt')} {formatDate(device.createdAt)} · {t('hardware.online')}
        </div>
      </div>
      <Button
        size='mini'
        type='text'
        icon={<Delete theme='outline' size='16' />}
        className={styles.removeBtn}
        onClick={() => handleRemove(device.id)}
        aria-label={t('hardware.remove')}
      />
    </div>
  );

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div className={styles.headerTitleRow}>
          <span className={styles.title}>{t('hardware.title')}</span>
          <Button type='primary' icon={<Plus theme='outline' size='16' />} onClick={() => setModalOpen(true)}>
            {t('hardware.addDevice')}
          </Button>
        </div>
        <div className={styles.desc}>{t('hardware.description')}</div>
      </div>

      {/* 蓝牙 / WIFI 左右排布（窄屏自动换行为上下） */}
      <div className={styles.sectionsRow}>
        <div className={styles.section}>
          <div className={styles.sectionTitle}>
            <span className={styles.sectionTitleIcon}>
              <Bluetooth theme='outline' size='14' fill='currentColor' />
            </span>
            {t('hardware.typeBluetooth')}
          </div>
          {devicesByType.bluetooth.length === 0 ? (
            <div className={styles.emptyRow}>
              <Empty description={t('hardware.empty')} />
            </div>
          ) : (
            <div className={styles.cardList}>{devicesByType.bluetooth.map(renderDeviceCard)}</div>
          )}
        </div>

        <div className={styles.section}>
          <div className={styles.sectionTitle}>
            <span className={styles.sectionTitleIcon}>
              <Wifi theme='outline' size='14' fill='currentColor' />
            </span>
            {t('hardware.typeWifi')}
          </div>
          {devicesByType.wifi.length === 0 ? (
            <div className={styles.emptyRow}>
              <Empty description={t('hardware.empty')} />
            </div>
          ) : (
            <div className={styles.cardList}>{devicesByType.wifi.map(renderDeviceCard)}</div>
          )}
        </div>
      </div>

      {devices.length === 0 && <div className={styles.emptyHint}>{t('hardware.emptyHint')}</div>}

      <Modal
        title={t('hardware.addDevice')}
        visible={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={handleAdd}
        okText={t('common.confirm', { defaultValue: 'OK' })}
        cancelText={t('common.cancel', { defaultValue: 'Cancel' })}
        autoFocus={false}
      >
        <div className={styles.form}>
          <div className={styles.field}>
            <label className={styles.label}>{t('hardware.deviceType')}</label>
            <Radio.Group value={type} onChange={(v) => setType(v as DeviceType)}>
              <Radio value='bluetooth'>
                <span className='inline-flex items-center gap-4px'>
                  <Bluetooth theme='outline' size='14' /> {t('hardware.typeBluetooth')}
                </span>
              </Radio>
              <Radio value='wifi'>
                <span className='inline-flex items-center gap-4px'>
                  <Wifi theme='outline' size='14' /> {t('hardware.typeWifi')}
                </span>
              </Radio>
            </Radio.Group>
          </div>
          <div className={styles.field}>
            <label className={styles.label}>{t('hardware.deviceName')}</label>
            <Input value={name} onChange={setName} placeholder={t('hardware.deviceNamePlaceholder')} />
          </div>
          <div className={styles.field}>
            <label className={styles.label}>{t('hardware.deviceAddress')}</label>
            <div className='flex gap-8px'>
              <Input
                value={address}
                onChange={setAddress}
                placeholder={t('hardware.deviceAddressPlaceholder')}
                style={{ flex: 1 }}
              />
              <Button loading={scanning} onClick={handleScan}>
                {t('hardware.scan')}
              </Button>
            </div>
          </div>
          {scanHint && <div className={styles.scanHint}>{scanHint}</div>}
          {scanResults.length > 0 && (
            <div className={styles.scanList}>
              <div className={styles.scanListLabel}>{t('hardware.scanResults', { defaultValue: 'Scan results' })}</div>
              {scanResults.map((device, index) => (
                <div
                  key={`${device.type}-${device.address || device.name}-${index}`}
                  className={styles.scanItem}
                  onClick={() => handlePickScanResult(device)}
                  role='button'
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') handlePickScanResult(device);
                  }}
                >
                  {device.type === 'bluetooth' ? (
                    <Bluetooth theme='outline' size='14' />
                  ) : (
                    <Wifi theme='outline' size='14' />
                  )}
                  <span className={styles.scanName}>{device.name}</span>
                  {device.address && <span className={styles.scanAddr}>{device.address}</span>}
                  {device.signal != null && <span className={styles.scanSignal}>{device.signal}%</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};

export default HardwarePage;
