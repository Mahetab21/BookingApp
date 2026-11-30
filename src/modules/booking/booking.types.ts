import type { QuoteInput } from '../availability/availability.validation';
import type { BookingFilters, GuestBooking, StaffBooking } from './booking.validation';

export type BookingInput = GuestBooking & Partial<Pick<StaffBooking, 'channel'>>;
export interface BookingContext { actorId: string; propertyId?: string }
export interface Night { stayDate: string; priceMinor: number }
export interface RoomCandidate { id: string; cancelBy: Date }
export interface Booking extends Omit<QuoteInput, 'bookingId'> {
  id: string;
  reference: string;
  userId: string | null;
  guestName: string;
  guestEmail: string;
  channel: 'online' | StaffBooking['channel'];
  status: NonNullable<BookingFilters['status']>;
  currency: string;
  totalMinor: number;
  cancelBy: Date;
  createdAt: Date;
  checkedInAt: Date | null;
  checkedOutAt: Date | null;
  roomId: string;
  roomNumber: string;
}
export interface BookingDetail extends Booking { nights: Night[] }
