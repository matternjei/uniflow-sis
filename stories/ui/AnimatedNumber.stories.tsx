import type { Meta, StoryObj } from '@storybook/react-vite';
import AnimatedNumber from '../../components/ui/AnimatedNumber';

const meta: Meta<typeof AnimatedNumber> = {
  title: 'UI/AnimatedNumber',
  component: AnimatedNumber,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj<typeof AnimatedNumber>;

export const Default: Story = { args: { value: 248 } };
export const WithPrefix: Story = { args: { value: 1200, prefix: 'GHS ' } };
export const WithSuffix: Story = { args: { value: 95, suffix: '%' } };
export const Decimals: Story = { args: { value: 3.85, decimals: 2, prefix: 'GPA: ' } };
export const SlowAnimation: Story = { args: { value: 500, duration: 3000 } };
export const LargeNumber: Story = {
  args: { value: 12450, prefix: 'GHS ', className: 'text-3xl font-bold text-brand-600' },
};
