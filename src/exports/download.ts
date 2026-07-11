export function sanitizeDownloadName(name: string): string {
  const printable = Array.from(name.normalize('NFKC'), (character) => character.charCodeAt(0) < 32 ? '-' : character).join('');
  const sanitized = printable.replace(/[<>:"/\\|?*]+/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/g, '');
  return (sanitized || 'floor-plan').slice(0, 100);
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
