import type { Meta, StoryObj } from '@storybook/react-vite';
import StatusPipeline from '../../components/ui/StatusPipeline';

const meta: Meta<typeof StatusPipeline> = {
  title: 'UI/StatusPipeline',
  component: StatusPipeline,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj<typeof StatusPipeline>;

const RESULT_STEPS = [
  { key: 'DRAFT', label: 'Draft' },
  { key: 'SUBMITTED', label: 'Submitted' },
  { key: 'DEPT_APPROVED', label: 'Dept Approved' },
  { key: 'PUBLISHED', label: 'Published' },
];

export const ResultsApproval: Story = {
  args: {
    steps: RESULT_STEPS,
    currentStep: 'SUBMITTED',
  },
};

export const Completed: Story = {
  args: {
    steps: RESULT_STEPS,
    currentStep: 'PUBLISHED',
  },
};
