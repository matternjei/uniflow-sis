import type { Meta, StoryObj } from '@storybook/react-vite';
import EmptyState from '../../components/ui/EmptyState';

const meta: Meta<typeof EmptyState> = {
  title: 'UI/EmptyState',
  component: EmptyState,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj<typeof EmptyState>;

export const Default: Story = { args: { title: 'No data found' } };
export const WithDescription: Story = { args: { title: 'No students', description: 'Import students using the CSV upload feature.' } };
export const WithIcon: Story = { args: { icon: 'fa-solid fa-graduation-cap', title: 'No graduates yet', description: 'Students will appear here once they complete their programme.' } };
