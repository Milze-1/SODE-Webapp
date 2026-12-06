// pdfmake 0.3 ships without TypeScript types. Only the server API used by
// lib/report-documents.ts is described here.
declare module 'pdfmake' {
  interface PdfOutput { getBuffer(): Promise<Buffer> }
  const pdfmake: {
    addFonts(fonts: Record<string, Record<string, string>>): void;
    setUrlAccessPolicy?(fn: (url: string) => boolean): void;
    setLocalAccessPolicy?(fn: (path: string) => boolean): void;
    createPdf(docDefinition: Record<string, unknown>): PdfOutput;
  };
  export default pdfmake;
}
