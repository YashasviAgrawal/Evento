/**
 * Unit tests for editing a ticket tier after approval. No database needed.
 */
import { describe, expect, it } from 'vitest';
import { checkTicketTypeEdit, type StoredTicketType } from './ticket-type.rules';

function tier(overrides: Partial<StoredTicketType> = {}): StoredTicketType {
  return {
    name: 'General',
    pricePaise: 50_000,
    quantityTotal: 100,
    quantitySold: 0,
    quantityHeld: 0,
    minPerOrder: 1,
    maxPerOrder: 10,
    seatsPerTicket: 1,
    saleStartsAt: null,
    saleEndsAt: null,
    isActive: true,
    ...overrides,
  };
}

describe('checkTicketTypeEdit', () => {
  it('lets a tier with sales be renamed, repriced and grown', () => {
    const changes = checkTicketTypeEdit(tier({ quantitySold: 40 }), {
      name: 'General Admission',
      price: 650,
      quantityTotal: 150,
    });
    expect(changes).toEqual([
      { field: 'name', from: 'General', to: 'General Admission' },
      { field: 'pricePaise', from: 50_000, to: 65_000 },
      { field: 'quantityTotal', from: 100, to: 150 },
    ]);
  });

  it('allows shrinking capacity down to exactly what is sold plus held', () => {
    expect(() => checkTicketTypeEdit(tier({ quantitySold: 30, quantityHeld: 5 }), { quantityTotal: 35 })).not.toThrow();
  });

  it('refuses capacity below sold plus held', () => {
    expect(() => checkTicketTypeEdit(tier({ quantitySold: 30, quantityHeld: 5 }), { quantityTotal: 34 })).toThrow(
      /35 ticket\(s\) already sold or held/,
    );
  });

  it('locks seats per ticket once anything is sold or held', () => {
    expect(() => checkTicketTypeEdit(tier({ quantityHeld: 1 }), { seatsPerTicket: 2 })).toThrow(/admits/);
    // Re-sending the same value is not a change.
    expect(() => checkTicketTypeEdit(tier({ quantitySold: 3 }), { seatsPerTicket: 1 })).not.toThrow();
  });

  it('allows changing seats per ticket before any sale', () => {
    expect(checkTicketTypeEdit(tier(), { seatsPerTicket: 2 })).toEqual([
      { field: 'seatsPerTicket', from: 1, to: 2 },
    ]);
  });

  it('checks order limits against the stored values', () => {
    expect(() => checkTicketTypeEdit(tier({ minPerOrder: 4 }), { maxPerOrder: 2 })).toThrow(/Maximum per order/);
  });

  it('checks the sale window against the stored values', () => {
    const saleStartsAt = new Date('2027-01-10T10:00:00Z');
    expect(() =>
      checkTicketTypeEdit(tier({ saleStartsAt }), { saleEndsAt: '2027-01-09T10:00:00.000Z' }),
    ).toThrow(/end after they start/);
  });

  it('reports no changes for a no-op edit', () => {
    expect(checkTicketTypeEdit(tier(), { name: 'General', isActive: true })).toEqual([]);
  });
});
