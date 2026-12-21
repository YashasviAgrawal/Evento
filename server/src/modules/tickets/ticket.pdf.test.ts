import { expect, it } from 'vitest';
import QRCode from 'qrcode';
import { renderTicketsPdf } from './ticket.pdf';
import type { TicketView } from './ticket.service';

it('renders a ticket and its QR image without filesystem assets', async () => {
  const qrDataUrl = await QRCode.toDataURL('pdf-rendering-test');
  const ticket: TicketView = {
    id: 'test-ticket', ticketCode: 'TEST', attendeeName: 'Test attendee', seatLabel: null,
    status: 'confirmed', checkedInAt: null, qrPayload: 'pdf-rendering-test', qrDataUrl,
    bookingCode: 'TEST', ticketTypeName: 'Standard',
    event: {
      id: 'test-event', title: 'Test event', startsAt: new Date('2027-01-01T12:00:00Z'),
      endsAt: new Date('2027-01-01T14:00:00Z'), timezone: 'Asia/Kolkata',
      venueName: 'Test venue', addressLine1: 'Test address', cityName: 'Test city',
    },
  };
  const pdf = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    renderTicketsPdf([ticket], { bookingCode: 'TEST', customerName: 'Test attendee', totalPaise: 10000 })
      .on('data', (chunk: Buffer) => chunks.push(chunk))
      .on('error', reject)
      .on('end', () => resolve(Buffer.concat(chunks)));
  });
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.toString('latin1')).toContain('/Subtype /Image');
  expect(pdf.length).toBeGreaterThan(1000);
});
