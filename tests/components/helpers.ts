import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';

let container: AstroContainer | undefined;

/** Renders an Astro component to an HTML string. */
export async function render(component: any, props: Record<string, unknown> = {}, slots?: Record<string, string>): Promise<string> {
  container ??= await AstroContainer.create();
  return container.renderToString(component, { props, slots });
}

/** Parses rendered HTML, so a test can ask for "the svg inside the Going button" instead of matching strings. */
export function dom(html: string): Document {
  const { document } = new Window();
  document.body.innerHTML = html;
  return document as unknown as Document;
}
