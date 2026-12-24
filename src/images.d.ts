/** A picture in the code is what the bundler gives for it. */
declare module "*.png" {
    const source: number;
    export default source;
}
