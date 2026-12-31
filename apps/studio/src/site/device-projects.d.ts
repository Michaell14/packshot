/** What the studio opens for each device on the sheet, made from `alone` in shots/line-up.ts. See build/pages.ts. */
declare module 'virtual:device-projects' {
  const projects: Record<string, import('@packshot/core').ProjectInput>
  export default projects
}
