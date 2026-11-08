import { ApiProperty } from '@nestjs/swagger';
import { AirlineDocument } from '../schemas/airline.schema';

/** Money is stored in USD cents (team decision). */
export const PLATFORM_CURRENCY = 'USD';

export class BaggagePolicyResponseDto {
  /** USD cents. */
  extraBagPrice!: number;
  maxExtraBagsPerPassenger!: number;
  @ApiProperty({ enum: [PLATFORM_CURRENCY] })
  currency!: typeof PLATFORM_CURRENCY;
}

export class CancellationTierResponseDto {
  daysBeforeDeparture!: number;
  refundPercent!: number;
}

export class AirlineResponseDto {
  id!: string;
  name!: string;
  code!: string;

  @ApiProperty({ type: String, nullable: true })
  logoUrl!: string | null;

  /** False when an admin has deactivated the airline (ACC-15). */
  isActive!: boolean;

  @ApiProperty({
    type: BaggagePolicyResponseDto,
    nullable: true,
    description: 'Null means no extra bags are allowed (FLT-08).',
  })
  baggagePolicy!: BaggagePolicyResponseDto | null;

  /** Sorted by daysBeforeDeparture, lowest first. */
  @ApiProperty({ type: [CancellationTierResponseDto] })
  cancellationTiers!: CancellationTierResponseDto[];
}

export function toAirlineResponse(
  airline: AirlineDocument,
): AirlineResponseDto {
  const policy = airline.baggagePolicy;
  return {
    id: airline.id as string,
    name: airline.name,
    code: airline.code,
    logoUrl: airline.logoUrl ?? null,
    isActive: airline.isActive,
    baggagePolicy: policy
      ? {
          extraBagPrice: policy.extraBagPrice,
          maxExtraBagsPerPassenger: policy.maxExtraBagsPerPassenger,
          currency: PLATFORM_CURRENCY,
        }
      : null,
    cancellationTiers: airline.cancellationTiers.map((tier) => ({
      daysBeforeDeparture: tier.daysBeforeDeparture,
      refundPercent: tier.refundPercent,
    })),
  };
}
