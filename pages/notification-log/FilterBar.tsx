import React from 'react';
import { Card, Input, Select, Button } from '../../components/ui';
import { NotificationCategory } from './types';

export interface FilterBarProps {
    searchQuery: string;
    setSearchQuery: (v: string) => void;
    statusFilter: string;
    setStatusFilter: (v: string) => void;
    categoryFilter: NotificationCategory;
    setCategoryFilter: (v: NotificationCategory) => void;
    dateFrom: string;
    setDateFrom: (v: string) => void;
    dateTo: string;
    setDateTo: (v: string) => void;
    filteredCount: number;
    totalCount: number;
}

export const FilterBar: React.FC<FilterBarProps> = ({
    searchQuery, setSearchQuery,
    statusFilter, setStatusFilter,
    categoryFilter, setCategoryFilter,
    dateFrom, setDateFrom,
    dateTo, setDateTo,
    filteredCount, totalCount,
}) => {
    const hasFilters = searchQuery || statusFilter !== 'all' || categoryFilter !== 'all' || dateFrom || dateTo;

    return (
        <Card>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="lg:col-span-2">
                    <Input
                        label="Search"
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Search by email, subject, or content..."
                    />
                </div>
                <Select
                    label="Status"
                    value={statusFilter}
                    onChange={e => setStatusFilter(e.target.value)}
                    options={[
                        { value: 'all', label: 'All Statuses' },
                        { value: 'PENDING', label: 'Pending' },
                        { value: 'PROCESSING', label: 'Processing' },
                        { value: 'SUCCESS', label: 'Sent' },
                        { value: 'ERROR', label: 'Failed' },
                    ]}
                />
                <Select
                    label="Category"
                    value={categoryFilter}
                    onChange={e => setCategoryFilter(e.target.value as NotificationCategory)}
                    options={[
                        { value: 'all', label: 'All Categories' },
                        { value: 'system', label: 'System' },
                        { value: 'academic', label: 'Academic' },
                        { value: 'financial', label: 'Financial' },
                        { value: 'administrative', label: 'Administrative' },
                    ]}
                />
                <div>
                    <Input
                        label="Date From"
                        type="date"
                        value={dateFrom}
                        onChange={e => setDateFrom(e.target.value)}
                    />
                </div>
            </div>
            <div className="mt-3 flex items-center gap-3 flex-wrap">
                <Input
                    label="Date To"
                    type="date"
                    value={dateTo}
                    onChange={e => setDateTo(e.target.value)}
                />
                {hasFilters && (
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                            setSearchQuery('');
                            setStatusFilter('all');
                            setCategoryFilter('all');
                            setDateFrom('');
                            setDateTo('');
                        }}
                        icon={<i className="fa-solid fa-filter-circle-xmark"></i>}
                    >
                        Clear Filters
                    </Button>
                )}
                <span className="text-xs text-slate-500 dark:text-slate-400 ml-auto">
                    {filteredCount} of {totalCount} notifications
                </span>
            </div>
        </Card>
    );
};
