import { API, DynamicPlatformPlugin, Logger, PlatformAccessory, PlatformConfig, Service, Characteristic } from 'homebridge';
import { TeslaCameraAccessory } from './TeslaCameraAccessory';
import { TeslaAPI } from './TeslaAPI';

const PLATFORM_NAME = 'TeslaSentryCameras';
const PLUGIN_NAME = 'homebridge-tesla-sentry-cameras';

export class TeslaSentryCamerasPlatform implements DynamicPlatformPlugin {
  public readonly Service: typeof Service = this.api.hap.Service;
  public readonly Characteristic: typeof Characteristic = this.api.hap.Characteristic;
  public readonly accessories: PlatformAccessory[] = [];
  private teslaAPI: TeslaAPI;

  constructor(
    public readonly log: Logger,
    public readonly config: PlatformConfig,
    public readonly api: API,
  ) {
    this.log.debug('Finished initializing platform:', this.config.name);
    
    this.teslaAPI = new TeslaAPI(
      this.config.clientId,
      this.config.clientSecret,
      this.config.refreshToken,
      this.log
    );

    this.api.on('didFinishLaunching', () => {
      log.debug('Executed didFinishLaunching callback');
      this.discoverDevices();
    });
  }

  configureAccessory(accessory: PlatformAccessory) {
    this.log.info('Loading accessory from cache:', accessory.displayName);
    this.accessories.push(accessory);
  }

  async discoverDevices() {
    try {
      const vehicles = await this.teslaAPI.getVehicles();
      
      for (const vehicle of vehicles) {
        const uuid = this.api.hap.uuid.generate(vehicle.vin);
        const existingAccessory = this.accessories.find(accessory => accessory.UUID === uuid);
        
        const cameraNames = ['Front', 'Left Repeater', 'Right Repeater', 'Left Pillar', 'Right Pillar', 'Backup'];
        
        for (const cameraName of cameraNames) {
          const cameraUuid = this.api.hap.uuid.generate(`${vehicle.vin}_${cameraName}`);
          const existingCamera = this.accessories.find(accessory => accessory.UUID === cameraUuid);
          
          if (existingCamera) {
            this.log.info('Restoring existing camera from cache:', existingCamera.displayName);
            new TeslaCameraAccessory(this, existingCamera, vehicle, cameraName);
          } else {
            this.log.info('Adding new camera:', `${vehicle.display_name} ${cameraName}`);
            const accessory = new this.api.platformAccessory(`${vehicle.display_name} ${cameraName}`, cameraUuid);
            accessory.context.device = {
              vehicleId: vehicle.id,
              vin: vehicle.vin,
              cameraName: cameraName
            };
            new TeslaCameraAccessory(this, accessory, vehicle, cameraName);
            this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
          }
        }
      }
    } catch (error) {
      this.log.error('Error discovering Tesla vehicles:', error);
    }
  }
}

export = (api: API) => {
  api.registerPlatform(PLUGIN_NAME, PLATFORM_NAME, TeslaSentryCamerasPlatform);
};