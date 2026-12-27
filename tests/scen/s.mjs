export default async ({ view }) => {
  // board a boat, pose it offshore and look at hull, sails and water
  await view("ship", [209, 9, 14], [186, 3, 0], "d.ships.board(10); const s = d.ships.ships[1]; void s;");
};
