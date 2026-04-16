import React, { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import Tabs from '../../components/ui/Tabs';

const meta: Meta<typeof Tabs> = {
  title: 'UI/Tabs',
  component: Tabs,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj<typeof Tabs>;

const tabs = [
  { key: 'overview', label: 'Overview' },
  { key: 'results', label: 'Results' },
  { key: 'clinical', label: 'Clinical' },
  { key: 'finance', label: 'Finance' },
];

const TabsWrapper = (args: any) => {
  const [active, setActive] = useState(args.activeKey ?? 'overview');
  return <Tabs {...args} activeKey={active} onChange={setActive} />;
};

export const Underline: Story = {
  render: (args) => <TabsWrapper {...args} />,
  args: { tabs, activeKey: 'overview', variant: 'underline' },
};

export const Pills: Story = {
  render: (args) => <TabsWrapper {...args} />,
  args: { tabs, activeKey: 'overview', variant: 'pills' },
};

export const WithIcons: Story = {
  render: (args) => <TabsWrapper {...args} />,
  args: {
    tabs: [
      { key: 'overview', label: 'Overview', icon: 'fa-solid fa-chart-pie' },
      { key: 'students', label: 'Students', icon: 'fa-solid fa-users', count: 48 },
      { key: 'courses', label: 'Courses', icon: 'fa-solid fa-book', count: 12 },
    ],
    activeKey: 'overview',
  },
};

export const WithCounts: Story = {
  render: (args) => <TabsWrapper {...args} />,
  args: {
    tabs: [
      { key: 'all', label: 'All', count: 120 },
      { key: 'pending', label: 'Pending', count: 8 },
      { key: 'approved', label: 'Approved', count: 102 },
      { key: 'rejected', label: 'Rejected', count: 10 },
    ],
    activeKey: 'all',
    variant: 'pills',
  },
};
