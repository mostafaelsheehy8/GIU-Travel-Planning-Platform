import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

/**
 * An amount in one currency, for activity costs (ITN-10) and budgets (ITN-14,
 * ITN-16). Team decision: `amount` is an integer in the currency's smallest
 * unit (USD cents; JPY has no smaller unit), and `currency` is a supported
 * currency code from Countries.csv.
 */
@Schema({ _id: false })
export class Money {
  @Prop({
    required: true,
    min: 0,
    validate: {
      validator: Number.isInteger,
      message: '{PATH} must be a whole number',
    },
  })
  amount!: number;

  @Prop({ required: true })
  currency!: string;
}

export const MoneySchema = SchemaFactory.createForClass(Money);
