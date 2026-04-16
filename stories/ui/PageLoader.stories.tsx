import type { Meta, StoryObj } from '@storybook/react-vite';
import PageLoader from '../../components/ui/PageLoader';

const meta: Meta<typeof PageLoader> = {
  title: 'UI/PageLoader',
  component: PageLoader,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
};
export default meta;

type Story = StoryObj<typeof PageLoader>;

export const Default: Story = {};
