import { pdf } from '@react-pdf/renderer';
import React from 'react';

/**
 * Renders a @react-pdf/renderer Document element to a Blob and triggers
 * a browser download.
 *
 * @param documentElement - A React element whose root is a <Document> from @react-pdf/renderer
 * @param filename        - The filename for the downloaded file (e.g. "transcript.pdf")
 */
export async function downloadPDF(
    documentElement: React.ReactElement,
    filename: string,
): Promise<void> {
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
