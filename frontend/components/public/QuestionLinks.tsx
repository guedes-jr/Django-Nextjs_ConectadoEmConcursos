import Link from "next/link";

import { cardClass } from "@/components/public/PublicPage";
import { questionPath, type PublicQuestionCard } from "@/lib/public";

export function QuestionLinks({ items }: { items: PublicQuestionCard[] }) {
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.id}>
          <Link href={questionPath(item)} prefetch={false} className={`${cardClass} block hover:!border-blue-500`}>
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{[item.banca, item.year, item.topic].filter(Boolean).join(" · ")}</span>
            <span className="mt-1 block leading-6">{item.excerpt}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
