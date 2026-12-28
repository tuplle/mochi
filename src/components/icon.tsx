/** A lucide icon. Decorative: the text or label next to it says what it does. A plain function, not a component. */
export function Icon({ svg, class: extra = "size-5" }: { svg: string; class?: string }) {
  return <span aria-hidden="true" class={`block shrink-0 [&>svg]:size-full ${extra}`} dangerouslySetInnerHTML={svg} />;
}
