import { ScanFlow } from "@/components/scan-flow";

export default async function ScanPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  return <ScanFlow token={params.token ?? ""} />;
}
