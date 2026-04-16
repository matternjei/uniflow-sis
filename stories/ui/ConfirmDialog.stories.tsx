import React, { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import ConfirmDialog from '../../components/ui/ConfirmDialog';

const meta: Meta<typeof ConfirmDialog> = {
  title: 'UI/ConfirmDialog',
  component: ConfirmDialog,
  tags: ['autodocs'],
  parameters: { layout: 'centered' },
};
export default meta;

type Story = StoryObj<typeof ConfirmDialog>;

const DialogWrapper = (args: any) => {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button onClick={() => setOpen(true)} className="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm">
        Open Dialog
      </button>
      <ConfirmDialog {...args} isOpen={open} onConfirm={() => setOpen(false)} onCancel={() => setOpen(false)} />
    </>
  );
};

export const Danger: Story = {
  render: (args) => <DialogWrapper {...args} />,
  args: {
    title: 'Delete Student Record',
    message: 'This action cannot be undone. All data associated with this student will be permanently removed.',
    confirmLabel: 'Delete',
    variant: 'danger',
  },
};

export const Warning: Story = {
  render: (args) => <DialogWrapper {...args} />,
  args: {
    title: 'Submit Results',
    message: 'Once submitted, results cannot be edited without HOD approval. Are you sure you want to proceed?',
    confirmLabel: 'Submit',
    variant: 'warning',
  },
};

export const Info: Story = {
  render: (args) => <DialogWrapper {...args} />,
  args: {
    title: 'Publish Announcement',
    message: 'This announcement will be visible to all students immediately.',
    confirmLabel: 'Publish',
    variant: 'info',
  },
};

export const Loading: Story = {
  render: (args) => <DialogWrapper {...args} />,
  args: {
    title: 'Processing...',
    message: 'Please wait while the operation completes.',
    confirmLabel: 'Confirm',
    variant: 'info',
    loading: true,
  },
};
