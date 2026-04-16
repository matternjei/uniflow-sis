import React from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import Breadcrumbs from '../../components/ui/Breadcrumbs';

const meta: Meta<typeof Breadcrumbs> = {
  title: 'UI/Breadcrumbs',
  component: Breadcrumbs,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj<typeof Breadcrumbs>;

export const SingleLevel: Story = {
  decorators: [(Story) => <MemoryRouter initialEntries={['/results']}><Story /></MemoryRouter>],
};

export const Nested: Story = {
  decorators: [(Story) => <MemoryRouter initialEntries={['/admin/departments']}><Story /></MemoryRouter>],
};

export const DeepNested: Story = {
  decorators: [(Story) => <MemoryRouter initialEntries={['/clinical/facilities']}><Story /></MemoryRouter>],
};
