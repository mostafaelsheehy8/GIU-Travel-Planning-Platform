import { Injectable } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/decorators';
import { todayInPlatformZone } from '../common/time';
import { BudgetsService } from './budgets.service';
import { ItinerariesService } from './itineraries.service';
import { buildItineraryPdf } from './itinerary-pdf';
import { renderItineraryPdf } from './itinerary-pdf.renderer';

export interface ItineraryPdfFile {
  fileName: string;
  pdf: Buffer;
}

/**
 * ITN-28 (Bonus): exports one of the user's itineraries as a PDF. Team
 * decisions: only the owner may export it (403/404 like the other owner
 * routes), and if the exchange rates are unavailable the PDF is still made
 * with the totals as entered, as in the public view, instead of a 503.
 */
@Injectable()
export class ItineraryPdfService {
  constructor(
    private readonly itineraries: ItinerariesService,
    private readonly budgets: BudgetsService,
  ) {}

  async export(
    user: AuthenticatedUser,
    itineraryId: string,
    requestedCurrency?: string,
    now: Date = new Date(),
  ): Promise<ItineraryPdfFile> {
    const detail = await this.itineraries.getOwned(user, itineraryId);
    const [budget, names] = await Promise.all([
      // The detail already holds the numbered days and the city groups.
      // ITN-27: the owner's linked bookings count in the PDF's budget too.
      this.budgets.summaryForReader(
        itineraryId,
        { days: detail.days, groups: detail.groups },
        user,
        requestedCurrency,
        { withBookingsOf: user.id },
      ),
      this.itineraries.placeNames(),
    ]);
    const content = buildItineraryPdf({
      detail,
      budget,
      names,
      today: todayInPlatformZone(now),
    });
    return {
      fileName: content.fileName,
      pdf: await renderItineraryPdf(content),
    };
  }
}
