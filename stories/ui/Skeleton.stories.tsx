import type { Meta, StoryObj } from '@storybook/react-vite';
import Skeleton from '../../components/ui/Skeleton';

const meta: Meta<typeof Skeleton> = {
  title: 'UI/Skeleton',
  component: Skeleton,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj<typeof Skeleton>;

export const Text: Story = { args: { variant: 'text' } };
export const MultiLine: Story = { args: { variant: 'text', lines: 3 } };
export const Circular: Story = { args: { variant: 'circular', width: '48px', height: '48px' } };
export const Rectangular: Story = { args: { variant: 'rectangular', width: '200px', height: '60px' } };
export const CardSkeleton: Story = { args: { variant: 'card', height: '180px' } };
