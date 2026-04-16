import type { Meta, StoryObj } from '@storybook/react-vite';
import DataTable, { type Column } from '../../components/ui/DataTable';

interface Student {
  id: string;
  name: string;
  level: number;
  gpa: number;
  status: string;
  department: string;
}

const sampleData: Student[] = [
  { id: 'S1001', name: 'Ama Mensah', level: 300, gpa: 3.8, status: 'Active', department: 'Nursing' },
  { id: 'S1002', name: 'Kwame Asante', level: 200, gpa: 3.2, status: 'Active', department: 'Midwifery' },
  { id: 'S1003', name: 'Akua Boateng', level: 400, gpa: 2.9, status: 'Probation', department: 'Nursing' },
  { id: 'S1004', name: 'Kofi Owusu', level: 100, gpa: 3.5, status: 'Active', department: 'Nursing' },
  { id: 'S1005', name: 'Efua Darko', level: 300, gpa: 1.8, status: 'Suspended', department: 'Midwifery' },
  { id: 'S1006', name: 'Yaw Mensah', level: 200, gpa: 3.0, status: 'Active', department: 'Nursing' },
  { id: 'S1007', name: 'Abena Owusu', level: 100, gpa: 3.9, status: 'Active', department: 'Nursing' },
  { id: 'S1008', name: 'Kwesi Appiah', level: 300, gpa: 2.5, status: 'Active', department: 'Midwifery' },
  { id: 'S1009', name: 'Adwoa Sarpong', level: 400, gpa: 3.7, status: 'Active', department: 'Nursing' },
  { id: 'S1010', name: 'Nana Osei', level: 200, gpa: 2.1, status: 'Probation', department: 'Midwifery' },
  { id: 'S1011', name: 'Akosua Frimpong', level: 100, gpa: 3.4, status: 'Active', department: 'Nursing' },
  { id: 'S1012', name: 'Fiifi Mensah', level: 300, gpa: 2.8, status: 'Active', department: 'Midwifery' },
];

const columns: Column<Student>[] = [
  { key: 'id', header: 'Student ID', sortable: true, filterable: true },
  { key: 'name', header: 'Name', sortable: true, filterable: true },
  { key: 'level', header: 'Level', sortable: true, filterable: 'select', filterOptions: [
    { label: 'L100', value: '100' }, { label: 'L200', value: '200' },
    { label: 'L300', value: '300' }, { label: 'L400', value: '400' },
  ]},
  { key: 'gpa', header: 'GPA', sortable: true, render: (row) => (
    <span className={row.gpa < 2.0 ? 'text-red-600 font-semibold' : row.gpa >= 3.5 ? 'text-green-600 font-semibold' : ''}>
      {row.gpa.toFixed(2)}
    </span>
  )},
  { key: 'status', header: 'Status', sortable: true, filterable: 'select', filterOptions: [
    { label: 'Active', value: 'Active' }, { label: 'Probation', value: 'Probation' },
    { label: 'Suspended', value: 'Suspended' },
  ], render: (row) => (
    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
      row.status === 'Active' ? 'bg-green-100 text-green-800' :
      row.status === 'Probation' ? 'bg-yellow-100 text-yellow-800' :
      'bg-red-100 text-red-800'
    }`}>{row.status}</span>
  )},
  { key: 'department', header: 'Department', sortable: true },
];

const meta: Meta<typeof DataTable> = {
  title: 'UI/DataTable',
  component: DataTable,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj<typeof DataTable<Student>>;

export const Default: Story = {
  args: { columns, data: sampleData, pageSize: 5 },
};

export const WithGlobalSearch: Story = {
  args: { columns, data: sampleData, pageSize: 5, enableGlobalFilter: true },
};

export const WithColumnFilters: Story = {
  args: { columns, data: sampleData, pageSize: 5, enableColumnFilters: true, enableGlobalFilter: true },
};

export const WithRowSelection: Story = {
  args: {
    columns, data: sampleData, pageSize: 5, enableRowSelection: true,
    selectionActions: <button className="px-2 py-1 text-xs bg-red-500 text-white rounded">Delete Selected</button>,
  },
};

export const WithExport: Story = {
  args: { columns, data: sampleData, pageSize: 5, enableExport: true, exportFilename: 'students' },
};

export const WithColumnVisibility: Story = {
  args: { columns, data: sampleData, pageSize: 5, enableColumnVisibility: true },
};

export const AllFeatures: Story = {
  args: {
    columns, data: sampleData, pageSize: 5,
    enableGlobalFilter: true, enableColumnFilters: true,
    enableRowSelection: true, enableExport: true, enableColumnVisibility: true,
    exportFilename: 'students',
    selectionActions: <button className="px-2 py-1 text-xs bg-red-500 text-white rounded">Delete</button>,
  },
};

export const Loading: Story = {
  args: { columns, data: [], loading: true, skeletonRows: 5 },
};

export const Empty: Story = {
  args: { columns, data: [], emptyTitle: 'No students found', emptyDescription: 'Try adjusting your filters.' },
};

export const Compact: Story = {
  args: { columns, data: sampleData, pageSize: 5, compact: true },
};
