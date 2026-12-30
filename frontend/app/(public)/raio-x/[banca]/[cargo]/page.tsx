import { readXray, xrayMetadata, XrayView } from "@/components/public/XrayView";

type Props = { params: Promise<{ banca: string; cargo: string }> };

async function read({ params }: Props) {
  const { banca, cargo } = await params;
  return readXray(banca, cargo);
}

export async function generateMetadata(props: Props) { return xrayMetadata(await read(props)); }
export default async function XrayRolePage(props: Props) { return <XrayView data={await read(props)} />; }
