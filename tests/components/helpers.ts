import { experimental_AstroContainer as AstroContainer } from 'astro/container';

let container: AstroContainer | undefined;

/** Renders an Astro component to an HTML string. */
export async function render(component: any, props: Record<string, unknown> = {}, slots?: Record<string, string>): Promise<string> {
  container ??= await AstroContainer.create();
  return container.renderToString(component, { props, slots });
}
