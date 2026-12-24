export function deviceAllowed(
  maxDevices: number,
  activeDeviceIds: readonly string[],
  deviceId: string,
): boolean {
  if (activeDeviceIds.includes(deviceId)) return true;
  return activeDeviceIds.length < maxDevices;
}
