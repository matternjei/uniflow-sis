import React from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import PageTransition from '../../components/ui/PageTransition';

const meta: Meta<typeof PageTransition> = {
  title: 'UI/PageTransition',
  component: PageTransition,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj<typeof PageTransition>;

export const Default: Story = {
  decorators: [(Story) => <MemoryRouter initialEntries={['/demo']}><Story /></MemoryRouter>],
  args: {
    children: (
      <div className="p-6 bg-white dark:bg-slate-900 rounded-xl shadow-soft">
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">Page Content</h2>
        <p className="text-sm text-slate-500 mt-2">This content fades in with the page transition animation.</p>
      </div>
    ),
  },
};
