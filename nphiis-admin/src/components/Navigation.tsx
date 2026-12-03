'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  UsersIcon,
  ChartBarIcon,
  MapPinIcon,
  BeakerIcon,
  Cog6ToothIcon,
  ChevronDownIcon,
  ClipboardDocumentListIcon,
  ArrowPathIcon,
  BellAlertIcon,
  ChatBubbleLeftEllipsisIcon,
  EyeDropperIcon,
  ShieldCheckIcon,
  UserGroupIcon,
  PhoneIcon,
  KeyIcon,
  ShieldExclamationIcon,
} from '@heroicons/react/24/outline';
import { useAuth } from '@/lib/auth-context';
import { isCallCentreOnly, type Feature } from '@/lib/roles';

interface NavItem {
  name: string;
  href: string;
  icon: typeof UsersIcon;
  visible: boolean;
}

interface SettingsSubItem {
  name: string;
  href: string;
  icon: typeof ClipboardDocumentListIcon;
}

const SETTINGS_SUB_ITEMS: SettingsSubItem[] = [
  {
    name: 'Subscription logs',
    href: '/settings/subscription-logs',
    icon: ClipboardDocumentListIcon,
  },
  {
    name: 'EPID retry',
    href: '/settings/epid-retry',
    icon: ArrowPathIcon,
  },
  {
    name: 'Notification logs',
    href: '/settings/notification-logs',
    icon: BellAlertIcon,
  },
];

const OUTBREAK_SUB_ITEMS: Array<SettingsSubItem & { feature: Feature }> = [
  {
    name: 'EVD Daily Snapshot',
    href: '/outbreak-response/evd-snapshot',
    icon: ClipboardDocumentListIcon,
    feature: 'EVD_SNAPSHOT',
  },
  {
    name: 'Alert Management',
    href: '/outbreak-response/fvd-alerts',
    icon: BellAlertIcon,
    feature: 'FVD_ALERTS',
  },
];

export default function Navigation() {
  const { can, roles } = useAuth();
  // Call-centre agents see the Call Centre module and nothing else.
  const callCentreOnly = isCallCentreOnly(roles);
  const router = useRouter();
  const pathname = usePathname() ?? '';
  const showSettings = can('SUBSCRIPTION_LOGS_VIEW');
  const settingsActive = pathname.startsWith('/settings');
  const [settingsOpen, setSettingsOpen] = useState(settingsActive);
  const outbreakItems = OUTBREAK_SUB_ITEMS.filter((item) => can(item.feature));
  const showOutbreak = outbreakItems.length > 0 && !callCentreOnly;
  const outbreakActive = pathname.startsWith('/outbreak-response');
  const [outbreakOpen, setOutbreakOpen] = useState(outbreakActive);

  useEffect(() => {
    if (outbreakActive) {
      setOutbreakOpen(true);
    }
  }, [outbreakActive]);

  useEffect(() => {
    if (settingsActive) {
      setSettingsOpen(true);
    }
  }, [settingsActive]);

  const navigation: NavItem[] = [
    { name: 'Dashboard', href: '/dashboard', icon: ChartBarIcon, visible: !callCentreOnly },
    { name: 'Users', href: '/users', icon: UsersIcon, visible: can('USERS_MANAGE') },
    { name: 'Roles', href: '/roles', icon: KeyIcon, visible: can('USERS_MANAGE') },
    { name: 'Locations', href: '/locations', icon: MapPinIcon, visible: !callCentreOnly },
    { name: 'Lab', href: '/lab', icon: BeakerIcon, visible: can('LAB_ACCESS') },
    {
      name: 'Screening',
      href: '/screenings',
      icon: ShieldCheckIcon,
      visible: can('SCREENINGS_VIEW'),
    },
    {
      name: 'Specimens',
      href: '/specimens',
      icon: EyeDropperIcon,
      visible: can('SPECIMENS_VIEW'),
    },
    {
      name: 'Contacts',
      href: '/contacts',
      icon: UserGroupIcon,
      visible: can('VHF_CONTACTS'),
    },
    {
      name: 'Rumours',
      href: '/rumours',
      icon: ChatBubbleLeftEllipsisIcon,
      visible: can('RUMOURS_TRIAGE'),
    },
    {
      name: 'Alert Log',
      href: '/call-centre',
      icon: PhoneIcon,
      visible: can('CALL_CENTRE'),
    },
  ];

  const renderGroup = (
    label: string,
    GroupIcon: typeof UsersIcon,
    items: SettingsSubItem[],
    groupActive: boolean,
    open: boolean,
    toggle: () => void,
  ) => (
    <div className="pt-1" key={label}>
      <button
        type="button"
        onClick={toggle}
        className={`group flex items-center w-full px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
          groupActive
            ? 'bg-nphi-gradient text-white shadow-sm'
            : 'text-nphi-900/70 hover:bg-nphi-50 hover:text-nphi-800'
        }`}
      >
        <GroupIcon
          className={`mr-3 h-5 w-5 flex-shrink-0 ${
            groupActive ? 'text-white' : 'text-nphi-700/70 group-hover:text-nphi-700'
          }`}
        />
        <span className="flex-1 text-left">{label}</span>
        <ChevronDownIcon
          className={`h-4 w-4 flex-shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          } ${groupActive ? 'text-white/90' : 'text-nphi-700/70'}`}
        />
      </button>

      {open && (
        <div className="mt-1 ml-3 pl-3 border-l border-nphi-100 space-y-1">
          {items.map((item) => {
            const Icon = item.icon;
            const current = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <button
                key={item.href}
                type="button"
                onClick={() => router.push(item.href)}
                className={`group flex items-center w-full px-3 py-2 rounded-xl text-sm font-medium transition-all ${
                  current
                    ? 'bg-nphi-50 text-nphi-900 ring-1 ring-nphi-100'
                    : 'text-nphi-900/70 hover:bg-nphi-50 hover:text-nphi-800'
                }`}
              >
                <Icon
                  className={`mr-2.5 h-4 w-4 flex-shrink-0 ${
                    current ? 'text-nphi-800' : 'text-nphi-700/70 group-hover:text-nphi-700'
                  }`}
                />
                {item.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <nav className="space-y-1.5">
      {navigation
        .filter((item) => item.visible)
        .map((item) => {
          const Icon = item.icon;
          const current = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <button
              key={item.name}
              type="button"
              onClick={() => router.push(item.href)}
              className={`group flex items-center w-full px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                current
                  ? 'bg-nphi-gradient text-white shadow-sm'
                  : 'text-nphi-900/70 hover:bg-nphi-50 hover:text-nphi-800'
              }`}
            >
              <Icon
                className={`mr-3 h-5 w-5 flex-shrink-0 ${
                  current ? 'text-white' : 'text-nphi-700/70 group-hover:text-nphi-700'
                }`}
              />
              {item.name}
            </button>
          );
        })}

      {showOutbreak &&
        renderGroup('Outbreak Response', ShieldExclamationIcon, outbreakItems, outbreakActive, outbreakOpen, () =>
          setOutbreakOpen((open) => !open),
        )}

      {showSettings &&
        renderGroup('Settings', Cog6ToothIcon, SETTINGS_SUB_ITEMS, settingsActive, settingsOpen, () =>
          setSettingsOpen((open) => !open),
        )}
    </nav>
  );
}
