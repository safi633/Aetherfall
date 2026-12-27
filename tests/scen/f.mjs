export default async ({ view }) => {
  await view("far-imp", [0, 24, 130], [-10, 6, 20]);
  await view("far-mesh", [0, 24, 130], [-10, 6, 20], "d.impostorOff(true)");
};
