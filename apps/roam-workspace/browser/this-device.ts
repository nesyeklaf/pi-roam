// The device Pi Roam runs on, whose machine rule decides who steers the browser there.

import { type Ctx, forbidden } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";

/** That device. */
export async function thisDevice(ctx: Ctx): Promise<MachineId> {
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (device === "") throw forbidden("browser: this Pi has no device of its own");
	// This device's one thing implements the machine interface.
	return device as string as MachineId;
}
