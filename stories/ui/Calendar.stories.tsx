import type { Meta, StoryObj } from '@storybook/react-vite';
import Calendar from '../../components/ui/Calendar';
import type { CalendarEvent } from '../../components/ui/Calendar';

const meta: Meta<typeof Calendar> = {
  title: 'UI/Calendar',
  component: Calendar,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj<typeof Calendar>;

const events: CalendarEvent[] = [
  { id: '1', date: '2026-04-07', title: 'Pharmacology Lecture', type: 'class' },
  { id: '2', date: '2026-04-07', title: 'Anatomy Lab', type: 'class' },
  { id: '3', date: '2026-04-10', title: 'Midterm Exam', type: 'exam' },
  { id: '4', date: '2026-04-14', title: 'Clinical Rotation Start', type: 'clinical' },
  { id: '5', date: '2026-04-14', title: 'Ward Orientation', type: 'clinical' },
  { id: '6', date: '2026-04-20', title: 'Assignment Due', type: 'deadline' },
  { id: '7', date: '2026-04-25', title: 'Final Exam', type: 'exam' },
  { id: '8', date: '2026-04-28', title: 'OSCE Assessment', type: 'clinical' },
];

export const Default: Story = { args: { month: 3, year: 2026, events } };

export const Empty: Story = { args: { month: 3, year: 2026, events: [] } };

export const BusyMonth: Story = {
  args: {
    month: 3,
    year: 2026,
    events: [
      ...events,
      { id: '9', date: '2026-04-02', title: 'Study Group', type: 'class' },
      { id: '10', date: '2026-04-05', title: 'Skills Lab', type: 'clinical' },
      { id: '11', date: '2026-04-12', title: 'Quiz', type: 'exam' },
      { id: '12', date: '2026-04-15', title: 'Report Due', type: 'deadline' },
      { id: '13', date: '2026-04-18', title: 'Night Shift', type: 'clinical' },
      { id: '14', date: '2026-04-22', title: 'Seminar', type: 'class' },
    ],
  },
};
