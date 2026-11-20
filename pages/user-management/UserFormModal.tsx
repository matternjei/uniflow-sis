import React from 'react';
import { User, UserRole, Student, Department } from '../../types';
import { Modal, Button, Input, Select } from '../../components/ui';

export interface UserFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAfterClose?: () => void;
  isEditing: boolean;
  editingOriginalUser: User | null;
  activeTab: 'STUDENTS' | 'STAFF';
  formData: {
    id: string;
    name: string;
    email: string;
    role: UserRole;
    program: string;
    sex: string;
    dateOfBirth: string;
  };
  onFormDataChange: (data: UserFormModalProps['formData']) => void;
  selectedDepartments: string[];
  onToggleDepartment: (deptName: string) => void;
  departments: Department[];
  allPrograms: string[];
  onSubmit: (e: React.FormEvent) => void;
}

export const UserFormModal: React.FC<UserFormModalProps> = ({
  isOpen,
  onClose,
  onAfterClose,
  isEditing,
  editingOriginalUser,
  activeTab,
  formData,
  onFormDataChange,
  selectedDepartments,
  onToggleDepartment,
  departments,
  allPrograms,
  onSubmit,
}) => {
  const editingUserDjangoId = String((editingOriginalUser as any)?.userId || '');
  const isHodForm = formData.role === UserRole.HOD;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      onAfterClose={onAfterClose}
      title={isEditing ? 'Edit User' : 'Add New User'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={onSubmit}>{isEditing ? 'Save Changes' : 'Create User'}</Button>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">

        <Input
          label={formData.role === UserRole.STUDENT ? 'Index Number (Student ID)' : 'Staff ID'}
          type="text"
          value={formData.id}
          onChange={(e) => onFormDataChange({...formData, id: e.target.value})}
          className={isEditing ? 'font-mono opacity-70' : 'font-mono'}
          placeholder={isEditing ? '' : 'Leave empty to auto-generate'}
          readOnly={isEditing}
          disabled={isEditing}
          helperText={isEditing ? 'ID cannot be changed.' : undefined}
        />

        <Input
          label="Full Name"
          type="text"
          required
          value={formData.name}
          onChange={(e) => onFormDataChange({...formData, name: e.target.value})}
        />

        <Select
          label="Sex"
          required
          value={formData.sex}
          onChange={(e) => onFormDataChange({...formData, sex: e.target.value})}
          placeholder="-- Select Sex --"
          options={[
            { value: 'MALE', label: 'Male' },
            { value: 'FEMALE', label: 'Female' },
          ]}
        />

        {formData.role === UserRole.STUDENT && (
          <Input
            label={isEditing && (editingOriginalUser as Student)?.dateOfBirth ? 'Date of Birth (Locked)' : 'Date of Birth'}
            type="date"
            required={!isEditing || !(editingOriginalUser as Student)?.dateOfBirth}
            value={formData.dateOfBirth}
            onChange={(e) => onFormDataChange({...formData, dateOfBirth: e.target.value})}
            disabled={isEditing && !!(editingOriginalUser as Student)?.dateOfBirth}
            iconRight={isEditing && (editingOriginalUser as Student)?.dateOfBirth ? 'fa-solid fa-lock' : undefined}
            helperText={isEditing && (editingOriginalUser as Student)?.dateOfBirth ? 'Locked after initial setup. Contact admin to change.' : undefined}
          />
        )}

        <Input
          label="Email"
          type="email"
          required
          value={formData.email}
          onChange={(e) => onFormDataChange({...formData, email: e.target.value})}
        />

        <div className="grid grid-cols-2 gap-4">
          <div>
            {activeTab === 'STUDENTS' ? (
              <Input
                label="Role"
                value="STUDENT"
                disabled
              />
            ) : (
              <Select
                label="Role"
                value={formData.role}
                onChange={(e) => onFormDataChange({...formData, role: e.target.value as UserRole})}
                disabled={isEditing && formData.role === UserRole.STUDENT}
                options={[UserRole.TUTOR, UserRole.HOD, UserRole.PRINCIPAL, UserRole.ADMIN].map(r => ({ value: r, label: r }))}
              />
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Departments</label>
            <div className="border border-slate-200 dark:border-slate-600 rounded-lg p-2 max-h-32 overflow-y-auto bg-white dark:bg-slate-700">
              {departments.length === 0 ? (
                <p className="p-2 text-sm text-slate-500 dark:text-slate-400">No departments available.</p>
              ) : departments.map(dept => {
                const hodAssignedElsewhere = isHodForm && !!dept.hodId && String(dept.hodId) !== editingUserDjangoId;
                return (
                  <label
                    key={dept.id}
                    className={`flex items-center justify-between gap-2 p-1 rounded ${
                      hodAssignedElsewhere
                        ? 'opacity-60 cursor-not-allowed'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-600 cursor-pointer'
                    }`}
                  >
                    <span className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        disabled={hodAssignedElsewhere}
                        checked={selectedDepartments.includes(dept.name)}
                        onChange={() => onToggleDepartment(dept.name)}
                        className="rounded text-brand-600 focus:ring-brand-500"
                      />
                      <span className="text-sm text-slate-700 dark:text-slate-300">{dept.name}</span>
                    </span>
                    {hodAssignedElsewhere && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">HOD assigned</span>
                    )}
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {formData.role === UserRole.STUDENT && (
          <Select
            label="Program of Study"
            value={formData.program}
            onChange={(e) => onFormDataChange({...formData, program: e.target.value})}
            placeholder="-- Select Program --"
            options={allPrograms.map((prog) => ({ value: prog, label: prog }))}
          />
        )}
      </form>
    </Modal>
  );
};
