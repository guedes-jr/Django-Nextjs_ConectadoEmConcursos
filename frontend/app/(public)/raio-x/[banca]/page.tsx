import { readXray, xrayMetadata, XrayView } from "@/components/public/XrayView";

type Props = { params: Promise<{ banca: string }> };

export async function generateMetadata({ params }: Props) { return xrayMetadata(await readXray((await params).banca)); }
export default async function XrayPage({ params }: Props) { return <XrayView data={await readXray((await params).banca)} />; }
