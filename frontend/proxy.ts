import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";


export function proxy(request: NextRequest) {
  const hasAuthenticationCookie =
    request.cookies.has("sessionid") || request.cookies.has("access");

  if (!hasAuthenticationCookie) {
    const url = process.env.APP_PUBLIC_URL
      ? new URL("/login", process.env.APP_PUBLIC_URL)
      : request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set(
      "next",
      `${request.nextUrl.pathname}${request.nextUrl.search}`,
    );
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/questions/:path*",
    "/exams/:path*",
    "/profile/:path*",
    "/plans/:path*",
    "/lousa/:path*",
    "/chatIA/:path*",
    "/concursos/:path*",
    "/noticias/:path*",
    "/artigos/:path*",
    "/simulations/:path*",
    "/notebooks/:path*",
    "/erros/:path*",
    "/indicar/:path*",
    "/flashcards/:path*",
    "/notes/:path*",
    "/summaries/:path*",
    "/materials/:path*",
    "/people/:path*",
    "/forum/:path*",
    "/feed/:path*",
    "/study/:path*",
    "/admin/:path*",
  ],
};
