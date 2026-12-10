// kaanifn.pages.dev is a free alias: every request is served by the chsefn Worker.
export const onRequest = ({ request, env }) => env.SITE.fetch(request);
