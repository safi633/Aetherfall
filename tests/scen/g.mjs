const V = {
  frost: [[-66, 5, 3], [-74, -0.5, -6], "d.place(-62, 6, d.phys.groundAt(-62, 6, 30, 0.4), 0)"],
  far: [[0, 22, 108], [-25, 5, 40], "d.place(0, 100, d.phys.groundAt(0, 100, 30, 0.4), 0)"],
  farmesh: [[0, 22, 108], [-25, 5, 40], "d.place(0, 100, d.phys.groundAt(0, 100, 30, 0.4), 0); d.impostorOff(true)"],
};
export default async ({ view }) => view(process.env.N, ...V[process.env.N]);
