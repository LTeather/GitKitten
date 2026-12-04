declare module 'virtual:gitkitten-file-icons' {
  const icons: import('./components/FileIcon').FileIconMap & {
    urls: Record<string, string>;
    light: import('./components/FileIcon').FileIconMap;
  };
  export default icons;
}
