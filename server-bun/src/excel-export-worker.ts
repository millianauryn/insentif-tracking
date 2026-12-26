// Worker pembangun workbook export: menerima { documents, context } berupa
// data polos, membalas ArrayBuffer file .xlsx. Berjalan di thread terpisah
// supaya pembuatan Excel tidak memblokir event loop API.
import { buildExportWorkbookFromData } from './excel-export.ts';

const ctx: any = globalThis as any;

ctx.onmessage = async (event: MessageEvent) => {
  const { documents, context } = event.data as any;
  try {
    const restored = {
      principals: new Map(context.principals),
      brands: new Map(context.brands),
      positionById: new Map(context.positionById),
      positionByName: new Map(context.positionByName),
    };
    const workbook = buildExportWorkbookFromData(documents, restored as any);
    const buffer = await workbook.xlsx.writeBuffer();
    const bytes = buffer instanceof ArrayBuffer ? buffer : (buffer as any).buffer.slice((buffer as any).byteOffset, (buffer as any).byteOffset + (buffer as any).byteLength);
    ctx.postMessage({ ok: true, buffer: bytes }, [bytes]);
  } catch (err: any) {
    ctx.postMessage({ ok: false, error: err?.message || 'Gagal membuat file Excel.' });
  }
};
