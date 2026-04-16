import React from 'react';
import AdminCourseMounting from '../components/AdminCourseMounting';
import BulkMountPanel from '../components/admin/BulkMountPanel';
import { PageHeader } from '../components/ui';

const CourseManager: React.FC = () => (
  <div className="space-y-6">
    <PageHeader
      title="Course Manager"
      icon="fa-solid fa-chalkboard-user"
      subtitle="Mount courses, assign tutors, and manage semester offerings."
    />
    <BulkMountPanel />
    <AdminCourseMounting />
  </div>
);

export default CourseManager;
