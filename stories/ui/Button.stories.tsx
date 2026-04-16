import type { Meta, StoryObj } from '@storybook/react-vite';
import Button from '../../components/ui/Button';

const meta: Meta<typeof Button> = {
  title: 'UI/Button',
  component: Button,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj<typeof Button>;

export const Primary: Story = { args: { children: 'Save Changes' } };
export const Secondary: Story = { args: { variant: 'secondary', children: 'Cancel' } };
export const Danger: Story = { args: { variant: 'danger', children: 'Delete Student' } };
export const Ghost: Story = { args: { variant: 'ghost', children: 'View Details' } };
export const Outline: Story = { args: { variant: 'outline', children: 'Export' } };
export const Accent: Story = { args: { variant: 'accent', children: 'New Entry' } };
export const WithIcon: Story = { args: { icon: 'fa-solid fa-plus', children: 'Add Student' } };
export const WithIconRight: Story = { args: { iconRight: 'fa-solid fa-arrow-right', children: 'Next Step' } };
export const Loading: Story = { args: { loading: true, children: 'Saving...' } };
export const Disabled: Story = { args: { disabled: true, children: 'Submit' } };
export const Small: Story = { args: { size: 'sm', children: 'Small' } };
export const Large: Story = { args: { size: 'lg', children: 'Large Button' } };
export const FullWidth: Story = { args: { fullWidth: true, children: 'Full Width' } };
