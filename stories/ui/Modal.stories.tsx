import React, { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import Modal from '../../components/ui/Modal';

const meta: Meta<typeof Modal> = {
  title: 'UI/Modal',
  component: Modal,
  tags: ['autodocs'],
  parameters: { layout: 'centered' },
};
export default meta;

type Story = StoryObj<typeof Modal>;

const ModalWrapper = (args: any) => {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button onClick={() => setOpen(true)} className="px-4 py-2 bg-brand-600 text-white rounded-lg">Open Modal</button>
      <Modal {...args} isOpen={open} onClose={() => setOpen(false)} />
    </>
  );
};

export const Default: Story = {
  render: (args) => <ModalWrapper {...args} />,
  args: {
    title: 'Confirm Action',
    children: <p className="text-sm text-slate-600">Are you sure you want to proceed with this action?</p>,
  },
};

export const Large: Story = {
  render: (args) => <ModalWrapper {...args} />,
  args: {
    title: 'Student Details',
    size: 'lg',
    children: <div className="space-y-3"><p className="text-sm">Name: Ama Mensah</p><p className="text-sm">Level: 300</p><p className="text-sm">GPA: 3.8</p></div>,
  },
};
