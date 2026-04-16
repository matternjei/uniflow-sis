import type { Meta, StoryObj } from '@storybook/react-vite';
import Card from '../../components/ui/Card';

const meta: Meta<typeof Card> = {
  title: 'UI/Card',
  component: Card,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj<typeof Card>;

export const Default: Story = {
  args: { children: <div className="p-4"><h3 className="text-lg font-semibold">Card Title</h3><p className="text-sm text-slate-500 mt-1">Card content goes here.</p></div> },
};

export const WithHeader: Story = {
  args: {
    title: 'Student Overview',
    children: <div className="p-4"><p className="text-sm text-slate-600">12 students enrolled this semester.</p></div>,
  },
};
