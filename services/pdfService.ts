import React from 'react';

/**
 * Renders a @react-pdf/renderer Document element to a Blob and triggers
 * a browser download. The PDF library (~500KB) is lazy-loaded on first call.
 *
 * @param documentElement - A React element whose root is a <Document> from @react-pdf/renderer
 * @param filename        - The filename for the downloaded file (e.g. "transcript.pdf")
 */
export async function downloadPDF(
    documentElement: React.ReactElement,
    filename: string,
): Promise<void> {
    const { pdf } = await import('@react-pdf/renderer');
    const blob = await pdf(documentElement).toBlob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

/**
 * Phase 4 stub — triggers Phase 5B StudentResultSlipPDF.
 * Replace with real implementation in Phase 5.
 */
export async function downloadResultSlip(
    _transcript: unknown,
    _studentName: string,
    _filteredYear?: number,
    _filteredSemester?: string,
): Promise<void> {
    console.info('[downloadResultSlip] PDF generation not yet implemented — coming in Phase 5.');
}
