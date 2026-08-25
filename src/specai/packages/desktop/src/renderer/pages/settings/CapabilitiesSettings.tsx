/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * CapabilitiesSettings — Skills, Tools (Pi SDK built-in), and MCP Services.
 *
 * Three distinct tabs:
 *   1. Skills — SKILL.md documents injected into LLM context
 *   2. Tools — Pi SDK built-in capabilities (read, bash, edit, write, etc.)
 *   3. MCP Services — external MCP server connections
 */

import { Tabs } from '@arco-design/web-react';
import { Tool } from '@icon-park/react';
import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SkillsHubSettings from './SkillsHubSettings';
import ToolsModalContent from '@/renderer/components/settings/SettingsModal/contents/ToolsModalContent';
import SettingsPageWrapper from './components/SettingsPageWrapper';

type CapabilitiesTab = 'skills' | 'tools' | 'mcp';

const isCapabilitiesTab = (value: string | null): value is CapabilitiesTab =>
  value === 'skills' || value === 'tools' || value === 'mcp';

import type { TFunction } from 'i18next';

interface BuiltinTool {
  name: string;
  description: string;
  category: string;
  icon: string;
}

function getBuiltinTools(t: TFunction): BuiltinTool[] {
  return [
    { name: t('settings.builtinTool.read.name',     { defaultValue: 'read' }),
      description: t('settings.builtinTool.read.description',     { defaultValue: 'Read file contents from the filesystem. Supports text and image files.' }),
      category: t('settings.builtinTool.read.category',           { defaultValue: 'File' }), icon: '📖' },
    { name: t('settings.builtinTool.write.name',    { defaultValue: 'write' }),
      description: t('settings.builtinTool.write.description',    { defaultValue: 'Write content to a file, creating it if needed.' }),
      category: t('settings.builtinTool.write.category',          { defaultValue: 'File' }), icon: '✏️' },
    { name: t('settings.builtinTool.edit.name',     { defaultValue: 'edit' }),
      description: t('settings.builtinTool.edit.description',     { defaultValue: 'Make precise edits to existing files using exact text replacement.' }),
      category: t('settings.builtinTool.edit.category',           { defaultValue: 'File' }), icon: '🔧' },
    { name: t('settings.builtinTool.bash.name',     { defaultValue: 'bash' }),
      description: t('settings.builtinTool.bash.description',     { defaultValue: 'Execute bash commands in the project working directory.' }),
      category: t('settings.builtinTool.bash.category',           { defaultValue: 'Execution' }), icon: '💻' },
    { name: t('settings.builtinTool.grep.name',     { defaultValue: 'grep' }),
      description: t('settings.builtinTool.grep.description',     { defaultValue: 'Search for text patterns in files using grep.' }),
      category: t('settings.builtinTool.grep.category',           { defaultValue: 'Search' }), icon: '🔍' },
    { name: t('settings.builtinTool.find.name',     { defaultValue: 'find' }),
      description: t('settings.builtinTool.find.description',     { defaultValue: 'List files and directories matching criteria.' }),
      category: t('settings.builtinTool.find.category',           { defaultValue: 'Search' }), icon: '📂' },
  ];
}

const CapabilitiesSettings: React.FC = () => {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<CapabilitiesTab>(() => {
    const tabParam = searchParams.get('tab');
    return isCapabilitiesTab(tabParam) ? tabParam : 'skills';
  });

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (isCapabilitiesTab(tabParam) && tabParam !== activeTab) {
      setActiveTab(tabParam);
    }
  }, [searchParams, activeTab]);

  const handleTabChange = (key: string) => {
    if (isCapabilitiesTab(key)) {
      setActiveTab(key);
      const next = new URLSearchParams(searchParams);
      next.set('tab', key);
      setSearchParams(next, { replace: true });
    }
  };

  return (
    <SettingsPageWrapper contentClassName='max-w-1200px' title={t('settings.capabilities', { defaultValue: 'Capabilities' })}>
      <Tabs
        activeTab={activeTab}
        onChange={handleTabChange}
        type='line'
        className='flex flex-col flex-1 min-h-0 [&>.arco-tabs-content]:pt-0'
      >
        <Tabs.TabPane key='skills' title={t('settings.capabilitiesTab.skills', { defaultValue: 'Skills' })}>
          <SkillsHubSettings withWrapper={false} />
        </Tabs.TabPane>
        <Tabs.TabPane
          key='tools'
          title={t('settings.capabilitiesTab.tools', { defaultValue: 'Built-in Tools' })}
        >
          <div className='flex flex-col gap-12px'>
            <div className='text-14px text-t-secondary mb-4px'>
              {t('settings.capabilitiesTab.toolsDescription', {
                defaultValue: 'Pi SDK built-in tools available to all conversations. These tools are always enabled and do not require configuration.',
              })}
            </div>
            {getBuiltinTools(t).map((tool) => (
              <div
                key={tool.name}
                className='bg-2 rd-12px border-1 border-solid border-arco-2 p-16px flex items-center gap-12px hover:bg-3 transition-colors'
              >
                <span className='text-24px shrink-0'>{tool.icon}</span>
                <div className='flex flex-col gap-2px min-w-0 flex-1'>
                  <div className='flex items-center gap-8px'>
                    <code className='text-14px font-mono font-semibold text-t-primary'>{tool.name}</code>
                    <span className='text-11px text-t-tertiary bg-1 px-6px py-1px rd-4px'>{tool.category}</span>
                  </div>
                  <div className='text-13px text-t-secondary'>{tool.description}</div>
                </div>
              </div>
            ))}
          </div>
        </Tabs.TabPane>
        <Tabs.TabPane
          key='mcp'
          title={t('settings.capabilitiesTab.mcp', { defaultValue: 'MCP Configuration' })}
        >
          <ToolsModalContent />
        </Tabs.TabPane>
      </Tabs>
    </SettingsPageWrapper>
  );
};

export default CapabilitiesSettings;
