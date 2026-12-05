/** What a listing must hold before the marketplace shows it, in the order a form asks for it. */
const REQUIRED_LISTING_FIELDS = [
  'logo',
  'shortDescription',
  'longDescription',
  'privacyPolicyUrl',
  'supportUrl',
] as const;

export type RequiredListingField = (typeof REQUIRED_LISTING_FIELDS)[number];

export function missingListingFields(
  listing: Record<Exclude<RequiredListingField, 'logo'>, string | null>,
  logoUrl: string | null,
): RequiredListingField[] {
  return REQUIRED_LISTING_FIELDS.filter(
    (field) => !(field === 'logo' ? logoUrl : listing[field]),
  );
}
