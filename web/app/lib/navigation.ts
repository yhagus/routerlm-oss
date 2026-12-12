import {
  BarChart3,
  Blocks,
  Boxes,
  CalendarClock,
  Cpu,
  FolderTree,
  Hourglass,
  KeyRound,
  LayoutDashboard,
  Magnet,
  MessageSquareText,
  Network,
  Settings,
  Sparkles,
  TriangleAlert,
  Users,
} from '@lucide/vue';
import type { Component } from 'vue';

export interface NavigationItem {
  label: string;
  path: string;
  icon: Component;
  isMaintainerOnly?: boolean;
}

export interface NavigationGroup {
  label: string;
  items: NavigationItem[];
}

export const navigationGroups: NavigationGroup[] = [
  {
    label: 'Gateway',
    items: [
      { label: 'Overview', path: '/', icon: LayoutDashboard },
      { label: 'Usage', path: '/usage', icon: BarChart3 },
      { label: 'Waiting Requests', path: '/waiting-requests', icon: Hourglass },
      { label: 'Affinities', path: '/affinities', icon: Magnet },
      { label: 'Error Captures', path: '/error-captures', icon: TriangleAlert },
      { label: 'Playground', path: '/playground', icon: MessageSquareText },
    ],
  },
  {
    label: 'Routing',
    items: [
      { label: 'Models', path: '/models', icon: Boxes },
      { label: 'Groups', path: '/groups', icon: FolderTree },
    ],
  },
  {
    label: 'Upstream',
    items: [
      { label: 'Providers', path: '/providers', icon: Network },
      { label: 'Upstream Models', path: '/upstream-models', icon: Cpu },
      { label: 'Model Releases', path: '/model-releases', icon: Sparkles, isMaintainerOnly: true },
      {
        label: 'Pricing Windows',
        path: '/pricing-windows',
        icon: CalendarClock,
        isMaintainerOnly: true,
      },
    ],
  },
  {
    label: 'Access',
    items: [
      { label: 'API Keys', path: '/api-keys', icon: KeyRound },
      { label: 'Integrations', path: '/integrations', icon: Blocks },
      { label: 'Users', path: '/users', icon: Users, isMaintainerOnly: true },
    ],
  },
  {
    label: 'System',
    items: [{ label: 'Settings', path: '/settings', icon: Settings, isMaintainerOnly: true }],
  },
];

export function navigationGroupsFor(isMaintainer: boolean): NavigationGroup[] {
  if (isMaintainer) return navigationGroups;
  return navigationGroups
    .map((group) => ({ ...group, items: group.items.filter((item) => !item.isMaintainerOnly) }))
    .filter((group) => group.items.length > 0);
}

export function findNavigationItem(path: string): NavigationItem | undefined {
  return navigationGroups
    .flatMap((group) => group.items)
    .find((item) => item.path === path || path.startsWith(`${item.path}/`));
}

export function isPageAt(link: string, path: string): boolean {
  return link === path || link.startsWith(`${path}?`);
}
