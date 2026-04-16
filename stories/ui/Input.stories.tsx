import type { Meta, StoryObj } from '@storybook/react-vite';
import Input from '../../components/ui/Input';
import Select from '../../components/ui/Select';
import Textarea from '../../components/ui/Textarea';

const inputMeta: Meta<typeof Input> = {
  title: 'UI/Input',
  component: Input,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default inputMeta;

type Story = StoryObj<typeof Input>;

export const Default: Story = { args: { label: 'Student Name', placeholder: 'Enter name...' } };
export const WithError: Story = { args: { label: 'Email', placeholder: 'email@example.com', error: 'Invalid email address' } };
export const Disabled: Story = { args: { label: 'Student ID', value: 'S1001', disabled: true } };

export const SelectInput: StoryObj<typeof Select> = {
  render: () => (
    <Select
      label="Department"
      options={[
        { value: 'nursing', label: 'Nursing' },
        { value: 'midwifery', label: 'Midwifery' },
      ]}
    />
  ),
};

export const TextareaInput: StoryObj<typeof Textarea> = {
  render: () => <Textarea label="Notes" placeholder="Enter additional notes..." rows={4} />,
};
