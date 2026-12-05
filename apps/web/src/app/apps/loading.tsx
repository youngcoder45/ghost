import { MarketplaceSkeleton } from "@/components/apps/marketplace";

export default function MarketplaceLoading() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-10 md:px-6">
      <MarketplaceSkeleton />
    </main>
  );
}
