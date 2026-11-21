import type { InstitutionSettings } from '../../types';
import { defaultInstitution } from '../../services/schoolBranding';
import React from 'react';
import {
    Document,
    Page,
    Text,
    View,
    StyleSheet,
    Font,
} from '@react-pdf/renderer';

Font.registerHyphenationCallback(word => [word]);

const colors = {
    brand: '#6366f1',
    slate900: '#0f172a',
    slate700: '#334155',
    slate500: '#64748b',
    slate200: '#e2e8f0',
    slate100: '#f1f5f9',
    emerald: '#059669',
    blue: '#2563eb',
    white: '#ffffff',
};

const styles = StyleSheet.create({
    page: {
        fontFamily: 'Helvetica',
        fontSize: 9,
        paddingHorizontal: 40,
        paddingVertical: 36,
        color: colors.slate900,
        backgroundColor: colors.white,
    },
    header: {
        borderBottomWidth: 2,
        borderBottomColor: colors.brand,
        paddingBottom: 10,
        marginBottom: 14,
    },
    universityName: {
        fontSize: 16,
        fontFamily: 'Helvetica-Bold',
        color: colors.brand,
        letterSpacing: 0.5,
    },
    headerSubtitle: {
        fontSize: 8,
        color: colors.slate500,
        marginTop: 2,
    },
    docTitle: {
        fontSize: 11,
        fontFamily: 'Helvetica-Bold',
        color: colors.slate900,
        marginTop: 4,
        textTransform: 'uppercase',
        letterSpacing: 1,
    },
    studentInfoBox: {
        flexDirection: 'row',
        backgroundColor: colors.slate100,
        borderRadius: 4,
        padding: 10,
        marginBottom: 14,
        gap: 20,
    },
    infoCol: { flex: 1 },
    infoLabel: {
        fontSize: 7,
        color: colors.slate500,
        fontFamily: 'Helvetica-Bold',
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    infoValue: {
        fontSize: 9,
        color: colors.slate900,
        fontFamily: 'Helvetica-Bold',
        marginTop: 1,
    },
    sectionTitle: {
        fontSize: 10,
        fontFamily: 'Helvetica-Bold',
        color: colors.brand,
        marginBottom: 6,
        marginTop: 10,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    tableHeader: {
        flexDirection: 'row',
        backgroundColor: colors.brand,
        paddingVertical: 5,
        paddingHorizontal: 6,
        borderRadius: 2,
    },
    tableHeaderText: {
        color: colors.white,
        fontFamily: 'Helvetica-Bold',
        fontSize: 7,
        textTransform: 'uppercase',
        letterSpacing: 0.4,
    },
    tableRow: {
        flexDirection: 'row',
        paddingVertical: 5,
        paddingHorizontal: 6,
        borderBottomWidth: 0.5,
        borderBottomColor: colors.slate200,
    },
    tableRowAlt: {
        backgroundColor: colors.slate100,
    },
    cellNo: { width: 30 },
    cellCode: { width: 80 },
    cellTitle: { flex: 1 },
    cellCredits: { width: 50, textAlign: 'center' as const },
    cellType: { width: 60, textAlign: 'center' as const },
    cellStatus: { width: 70, textAlign: 'center' as const },
    emptyMessage: {
        borderWidth: 0.5,
        borderColor: colors.slate200,
        borderRadius: 2,
        padding: 10,
        color: colors.slate500,
        fontSize: 8,
        textAlign: 'center' as const,
    },
    summaryBox: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
        marginTop: 10,
        paddingTop: 8,
        borderTopWidth: 1,
        borderTopColor: colors.slate200,
        gap: 30,
    },
    summaryItem: {
        alignItems: 'center' as const,
    },
    summaryLabel: {
        fontSize: 7,
        color: colors.slate500,
        fontFamily: 'Helvetica-Bold',
        textTransform: 'uppercase',
    },
    summaryValue: {
        fontSize: 14,
        fontFamily: 'Helvetica-Bold',
        color: colors.brand,
        marginTop: 2,
    },
    footer: {
        position: 'absolute' as const,
        bottom: 30,
        left: 40,
        right: 40,
        flexDirection: 'row',
        justifyContent: 'space-between',
        borderTopWidth: 0.5,
        borderTopColor: colors.slate200,
        paddingTop: 8,
    },
    footerText: {
        fontSize: 7,
        color: colors.slate500,
    },
    signatureArea: {
        marginTop: 40,
        flexDirection: 'row',
        justifyContent: 'space-between',
    },
    signatureLine: {
        width: 180,
        alignItems: 'center' as const,
    },
    signatureDots: {
        borderBottomWidth: 1,
        borderBottomColor: colors.slate700,
        borderBottomStyle: 'dotted' as const,
        width: '100%',
        marginBottom: 4,
    },
    signatureLabel: {
        fontSize: 7,
        color: colors.slate500,
        fontFamily: 'Helvetica-Bold',
        textTransform: 'uppercase',
    },
});

interface RegisteredCourse {
    courseCode: string;
    courseTitle: string;
    credits: number;
    type: string;
    registrationType: string;
    registrationStatus: string;
}

interface CourseRegistrationPDFProps {
    institution?: InstitutionSettings;
    studentName: string;
    studentId: string;
    programme: string;
    level: string;
    academicYear: string;
    semester: string;
    courses: RegisteredCourse[];
    registrationType?: 'REGULAR' | 'TRAIL' | 'RESIT';
    date: string;
}

const CourseRegistrationPDF: React.FC<CourseRegistrationPDFProps> = ({
    institution = defaultInstitution,
    studentName,
    studentId,
    programme,
    level,
    academicYear,
    semester,
    courses,
    registrationType,
    date,
}) => {
    const isTrailCourse = (course: RegisteredCourse) =>
        course.registrationType === 'TRAIL' || course.registrationType === 'RESIT';
    const filteredCourses = registrationType === 'REGULAR'
        ? courses.filter(c => !isTrailCourse(c))
        : registrationType === 'TRAIL' || registrationType === 'RESIT'
        ? courses.filter(isTrailCourse)
        : courses;
    const totalCredits = filteredCourses.reduce((sum, c) => sum + (c.credits || 0), 0);
    const regularCourses = registrationType === 'TRAIL' || registrationType === 'RESIT'
        ? []
        : filteredCourses.filter(c => !isTrailCourse(c));
    const trailCourses = registrationType === 'REGULAR'
        ? []
        : filteredCourses.filter(isTrailCourse);

    const renderTable = (items: RegisteredCourse[], startIndex: number = 1) => (
        <View>
            <View style={styles.tableHeader}>
                <Text style={[styles.tableHeaderText, styles.cellNo]}>#</Text>
                <Text style={[styles.tableHeaderText, styles.cellCode]}>Code</Text>
                <Text style={[styles.tableHeaderText, styles.cellTitle]}>Course Title</Text>
                <Text style={[styles.tableHeaderText, styles.cellCredits]}>Credits</Text>
                <Text style={[styles.tableHeaderText, styles.cellType]}>Type</Text>
                <Text style={[styles.tableHeaderText, styles.cellStatus]}>Status</Text>
            </View>
            {items.map((c, i) => (
                <View key={i} style={[styles.tableRow, i % 2 === 1 ? styles.tableRowAlt : {}]}>
                    <Text style={styles.cellNo}>{startIndex + i}</Text>
                    <Text style={[styles.cellCode, { fontFamily: 'Helvetica-Bold' }]}>{c.courseCode}</Text>
                    <Text style={styles.cellTitle}>{c.courseTitle}</Text>
                    <Text style={styles.cellCredits}>{c.credits}</Text>
                    <Text style={styles.cellType}>{c.type}</Text>
                    <Text style={[styles.cellStatus, {
                        color: c.registrationStatus === 'REGISTERED' ? colors.emerald :
                               c.registrationStatus === 'DEBARRED' ? '#dc2626' : colors.slate700
                    }]}>
                        {c.registrationStatus}
                    </Text>
                </View>
            ))}
        </View>
    );

    return (
        <Document>
            <Page size="A4" style={styles.page}>
                {/* Header */}
                <View style={styles.header}>
                    <Text style={styles.universityName}>{institution.displayName}</Text>
                    <Text style={styles.headerSubtitle}>Ministry of Health — Ghana Health Service</Text>
                    <Text style={styles.docTitle}>Course Registration Form</Text>
                </View>

                {/* Student Info */}
                <View style={styles.studentInfoBox}>
                    <View style={styles.infoCol}>
                        <Text style={styles.infoLabel}>Student Name</Text>
                        <Text style={styles.infoValue}>{studentName}</Text>
                    </View>
                    <View style={styles.infoCol}>
                        <Text style={styles.infoLabel}>Index Number</Text>
                        <Text style={styles.infoValue}>{studentId}</Text>
                    </View>
                    <View style={styles.infoCol}>
                        <Text style={styles.infoLabel}>Programme</Text>
                        <Text style={styles.infoValue}>{programme}</Text>
                    </View>
                </View>
                <View style={[styles.studentInfoBox, { marginTop: -8 }]}>
                    <View style={styles.infoCol}>
                        <Text style={styles.infoLabel}>Level</Text>
                        <Text style={styles.infoValue}>{level}</Text>
                    </View>
                    <View style={styles.infoCol}>
                        <Text style={styles.infoLabel}>Academic Year</Text>
                        <Text style={styles.infoValue}>{academicYear}</Text>
                    </View>
                    <View style={styles.infoCol}>
                        <Text style={styles.infoLabel}>Semester</Text>
                        <Text style={styles.infoValue}>Semester {semester}</Text>
                    </View>
                </View>

                {/* Regular Courses */}
                {regularCourses.length > 0 && (
                    <>
                        <Text style={styles.sectionTitle}>Registered Courses</Text>
                        {renderTable(regularCourses)}
                    </>
                )}

                {/* Trail/Resit Courses */}
                {trailCourses.length > 0 && (
                    <>
                        <Text style={[styles.sectionTitle, { color: '#d97706' }]}>
                            Resit / Trail Courses
                        </Text>
                        {renderTable(trailCourses, regularCourses.length + 1)}
                    </>
                )}

                {filteredCourses.length === 0 && (
                    <>
                        <Text style={styles.sectionTitle}>Registered Courses</Text>
                        <Text style={styles.emptyMessage}>No courses registered.</Text>
                    </>
                )}

                {/* Summary */}
                <View style={styles.summaryBox}>
                    <View style={styles.summaryItem}>
                        <Text style={styles.summaryLabel}>Total Courses</Text>
                        <Text style={styles.summaryValue}>{filteredCourses.length}</Text>
                    </View>
                    <View style={styles.summaryItem}>
                        <Text style={styles.summaryLabel}>Total Credits</Text>
                        <Text style={styles.summaryValue}>{totalCredits}</Text>
                    </View>
                </View>

                {/* Signature Area */}
                <View style={styles.signatureArea}>
                    <View style={styles.signatureLine}>
                        <View style={styles.signatureDots} />
                        <Text style={styles.signatureLabel}>Student Signature</Text>
                    </View>
                    <View style={styles.signatureLine}>
                        <View style={styles.signatureDots} />
                        <Text style={styles.signatureLabel}>Academic Advisor</Text>
                    </View>
                    <View style={styles.signatureLine}>
                        <View style={styles.signatureDots} />
                        <Text style={styles.signatureLabel}>HOD Approval</Text>
                    </View>
                </View>

                {/* Footer */}
                <View style={styles.footer} fixed>
                    <Text style={styles.footerText}>Generated: {date}</Text>
                    <Text style={styles.footerText}>{institution.footerName} — Student Information System</Text>
                </View>
            </Page>
        </Document>
    );
};

export default CourseRegistrationPDF;
