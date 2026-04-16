import React from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import PageHeader from '../../components/ui/PageHeader';

const meta: Meta<typeof PageHeader> = {
  title: 'UI/PageHeader',
  component: PageHeader,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj<typeof PageHeader>;

export const Default: Story = { args: { title: 'Student Directory' } };

export const WithSubtitle: Story = {
  args: { title: 'Results Entry', subtitle: 'Enter and manage examination results for the current semester.' },
};

export const WithIcon: Story = {
  args: { title: 'Clinical Postings', subtitle: 'Manage student clinical rotations.', icon: 'fa-solid fa-stethoscope' },
};

export const WithActions: Story = {
  args: {
    title: 'Fee Management',
    subtitle: 'Configure fee items and generate student bills.',
    icon: 'fa-solid fa-receipt',
    actions: (
      <div className="flex gap-2">
        <button className="px-4 py-2 text-sm font-medium bg-brand-600 text-white rounded-lg">Add Fee Item</button>
        <button className="px-4 py-2 text-sm font-medium bg-slate-100 text-slate-700 rounded-lg">Export</button>
      </div>
    ),
  },
};
