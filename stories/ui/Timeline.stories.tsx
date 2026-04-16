import type { Meta, StoryObj } from '@storybook/react-vite';
import Timeline from '../../components/ui/Timeline';
import type { TimelineEvent } from '../../components/ui/Timeline';

const meta: Meta<typeof Timeline> = {
  title: 'UI/Timeline',
  component: Timeline,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj<typeof Timeline>;

const sampleEvents: TimelineEvent[] = [
  { id: '1', date: 'Apr 2026', title: 'Results Published', description: 'Level 300 Semester 1 results approved and published.', variant: 'success', icon: 'fa-solid fa-check-circle' },
  { id: '2', date: 'Mar 2026', title: 'Clinical Posting Completed', description: 'Tamale Teaching Hospital — 6 week rotation.', variant: 'info', icon: 'fa-solid fa-hospital' },
  { id: '3', date: 'Feb 2026', title: 'Fee Payment Overdue', description: 'Outstanding balance of GHS 1,200.', variant: 'danger', icon: 'fa-solid fa-exclamation-triangle' },
  { id: '4', date: 'Jan 2026', title: 'Semester Registered', variant: 'neutral', icon: 'fa-solid fa-user-check' },
];

export const Default: Story = { args: { events: sampleEvents } };

export const Empty: Story = { args: { events: [] } };

export const SingleEvent: Story = {
  args: {
    events: [{ id: '1', date: 'Apr 2026', title: 'Graduated', description: 'Diploma in Registered General Nursing.', variant: 'success', icon: 'fa-solid fa-graduation-cap' }],
  },
};
