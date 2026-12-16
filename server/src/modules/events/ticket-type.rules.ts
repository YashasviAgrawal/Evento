/**
 * Rules for editing a ticket tier after it has been created.
 *
 * Organizers and admins can change a tier at any point in an event's life,
 * including after the event has been approved and tickets are on sale. These
 * rules are what keep such an edit from hurting people who already booked:
 *
 *  - capacity can never drop below what is already sold or held in checkout;
 *  - how many people one ticket admits is fixed once any ticket is committed,
 *    because it is printed on tickets that have already been issued;
 *  - the merged result must still be a valid tier (order limits, sale window).
 *
 * Prices may change freely: every booking snapshots the unit price and tier
 * name at checkout (see `booking_items`), so a reprice only affects new orders.
 *
 * Kept free of database access so it can be unit tested on its own.
 */
import { BadRequestError, ConflictError } from '../../utils/errors';
import { rupeesToPaise } from '../../utils/money';
import type { TicketTypeInput } from './event.schema';

/** The stored tier, as read under `FOR UPDATE` before an edit. */
export interface StoredTicketType {
  name: string;
  pricePaise: number;
  quantityTotal: number;
  quantitySold: number;
  quantityHeld: number;
  minPerOrder: number;
  maxPerOrder: number;
  seatsPerTicket: number;
  saleStartsAt: Date | null;
  saleEndsAt: Date | null;
  isActive: boolean;
}

/** One changed field, recorded in the audit log. */
export type TicketTypeChange = { field: string; from: unknown; to: unknown };

/**
 * Validate an edit against the stored tier and list what it would change.
 * Throws a 400/409 with a message the dashboard shows as-is.
 */
export function checkTicketTypeEdit(existing: StoredTicketType, input: Partial<TicketTypeInput>): TicketTypeChange[] {
  const committed = existing.quantitySold + existing.quantityHeld;

  if (input.quantityTotal !== undefined && input.quantityTotal < committed) {
    throw new ConflictError(
      `Capacity cannot be reduced below the ${committed} ticket(s) already sold or held`,
      'CAPACITY_BELOW_SOLD',
    );
  }

  if (
    input.seatsPerTicket !== undefined &&
    input.seatsPerTicket !== existing.seatsPerTicket &&
    committed > 0
  ) {
    throw new ConflictError(
      'How many people a ticket admits cannot change once tickets of this type are sold. Add a new tier instead.',
      'SEATS_LOCKED_AFTER_SALE',
    );
  }

  const minPerOrder = input.minPerOrder ?? existing.minPerOrder;
  const maxPerOrder = input.maxPerOrder ?? existing.maxPerOrder;
  if (maxPerOrder < minPerOrder) {
    throw new BadRequestError('Maximum per order cannot be lower than the minimum', 'INVALID_ORDER_RANGE');
  }

  const saleStartsAt = input.saleStartsAt ? new Date(input.saleStartsAt) : existing.saleStartsAt;
  const saleEndsAt = input.saleEndsAt ? new Date(input.saleEndsAt) : existing.saleEndsAt;
  if (saleStartsAt && saleEndsAt && saleEndsAt <= saleStartsAt) {
    throw new BadRequestError('Ticket sales must end after they start', 'INVALID_SALE_WINDOW');
  }

  const changes: TicketTypeChange[] = [];
  const note = (field: string, from: unknown, to: unknown) => {
    if (to !== undefined && to !== from) changes.push({ field, from, to });
  };
  note('name', existing.name, input.name);
  note('pricePaise', existing.pricePaise, input.price !== undefined ? rupeesToPaise(input.price) : undefined);
  note('quantityTotal', existing.quantityTotal, input.quantityTotal);
  note('minPerOrder', existing.minPerOrder, input.minPerOrder);
  note('maxPerOrder', existing.maxPerOrder, input.maxPerOrder);
  note('seatsPerTicket', existing.seatsPerTicket, input.seatsPerTicket);
  note('isActive', existing.isActive, input.isActive);
  return changes;
}
