import type { Meta, StoryObj } from '@storybook/react-vite';
import ProgressBar from '../../components/ui/ProgressBar';

const meta: Meta<typeof ProgressBar> = {
  title: 'UI/ProgressBar',
  component: ProgressBar,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj<typeof ProgressBar>;

export const Default: Story = { args: { value: 65 } };
export const WithLabel: Story = { args: { value: 72, label: 'Course Completion', showPercent: true } };
export const Success: Story = { args: { value: 100, variant: 'success', label: 'All Clear', showPercent: true } };
export const Warning: Story = { args: { value: 45, variant: 'warning', label: 'Attendance', showPercent: true } };
export const Danger: Story = { args: { value: 20, variant: 'danger', label: 'GPA Risk', showPercent: true } };
export const Small: Story = { args: { value: 80, size: 'sm' } };
export const Large: Story = { args: { value: 55, size: 'lg', label: 'Progress', showPercent: true } };
