import { Service, PlatformAccessory, CharacteristicValue, CameraController, CameraStreamingDelegate } from 'homebridge';
import { TeslaSentryCamerasPlatform } from './index';
import { StreamController } from './StreamController';

export class TeslaCameraAccessory {
  private service: Service;
  private streamController: StreamController;

  constructor(
    private readonly platform: TeslaSentryCamerasPlatform,
    private readonly accessory: PlatformAccessory,
    private readonly vehicle: any,
    private readonly cameraName: string,
  ) {
    // Set accessory information
    this.accessory.getService(this.platform.Service.AccessoryInformation)!
      .setCharacteristic(this.platform.Characteristic.Manufacturer, 'Tesla')
      .setCharacteristic(this.platform.Characteristic.Model, vehicle.model || 'Model 3')
      .setCharacteristic(this.platform.Characteristic.SerialNumber, `${vehicle.vin}_${cameraName}`);

    // Create the camera service
    this.service = this.accessory.getService(this.platform.Service.CameraControl) ||
      this.accessory.addService(this.platform.Service.CameraControl);

    // Create stream controller
    this.streamController = new StreamController(
      platform,
      accessory,
      vehicle.id,
      cameraName,
      platform.log
    );

    // Configure camera controller
    const cameraController = new platform.api.hap.CameraController({
      cameraStreamCount: 2,
      delegate: this.streamController,
      streamingOptions: {
        supportedCryptoSuites: [platform.api.hap.SRTPCryptoSuites.AES_CM_128_HMAC_SHA1_80],
        video: {
          resolutions: [
            [1920, 1080, 30],
            [1280, 720, 30],
            [640, 480, 30],
            [640, 360, 30],
            [320, 240, 15],
          ],
          codec: {
            profiles: [platform.api.hap.H264Profile.BASELINE, platform.api.hap.H264Profile.MAIN, platform.api.hap.H264Profile.HIGH],
            levels: [platform.api.hap.H264Level.LEVEL3_1, platform.api.hap.H264Level.LEVEL3_2, platform.api.hap.H264Level.LEVEL4_0],
          },
        },
        audio: {
          twoWayAudio: false,
          codecs: [
            {
              type: platform.api.hap.AudioStreamingCodecType.AAC_ELD,
              samplerate: platform.api.hap.AudioStreamingSamplerate.KHZ_16,
            },
          ],
        },
      },
    });

    this.accessory.configureController(cameraController);
    
    // Add motion sensor service (for sentry mode events)
    const motionService = this.accessory.getService(this.platform.Service.MotionSensor) ||
      this.accessory.addService(this.platform.Service.MotionSensor, `${cameraName} Motion`);
    
    motionService.setCharacteristic(this.platform.Characteristic.MotionDetected, false);
  }
}