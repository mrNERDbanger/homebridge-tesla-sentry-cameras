import axios, { AxiosInstance } from 'axios';
import { Logger } from 'homebridge';

export class TeslaAPI {
  private axiosInstance: AxiosInstance;
  private accessToken: string = '';
  private clientId: string;
  private clientSecret: string;
  private refreshToken: string;

  constructor(clientId: string, clientSecret: string, refreshToken: string, private log: Logger) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.refreshToken = refreshToken;
    
    this.axiosInstance = axios.create({
      baseURL: 'https://fleet-api.prd.na.vn.cloud.tesla.com',
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }

  async authenticate(): Promise<void> {
    try {
      const response = await axios.post('https://auth.tesla.com/oauth2/v3/token', {
        grant_type: 'refresh_token',
        client_id: this.clientId,
        client_secret: this.clientSecret,
        refresh_token: this.refreshToken,
      });
      
      this.accessToken = response.data.access_token;
      this.axiosInstance.defaults.headers.common['Authorization'] = `Bearer ${this.accessToken}`;
      this.log.info('Successfully authenticated with Tesla API');
    } catch (error) {
      this.log.error('Failed to authenticate with Tesla API:', error);
      throw error;
    }
  }

  async getVehicles(): Promise<any[]> {
    if (!this.accessToken) {
      await this.authenticate();
    }
    
    try {
      const response = await this.axiosInstance.get('/api/1/vehicles');
      return response.data.response;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        this.log.info('Token expired, re-authenticating...');
        await this.authenticate();
        const response = await this.axiosInstance.get('/api/1/vehicles');
        return response.data.response;
      }
      throw error;
    }
  }

  async wakeVehicle(vehicleId: string): Promise<void> {
    try {
      await this.axiosInstance.post(`/api/1/vehicles/${vehicleId}/wake_up`);
      this.log.debug(`Waking vehicle ${vehicleId}`);
      
      // Wait for vehicle to wake up
      for (let i = 0; i < 30; i++) {
        const vehicle = await this.getVehicleData(vehicleId);
        if (vehicle.state === 'online') {
          this.log.debug(`Vehicle ${vehicleId} is online`);
          return;
        }
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
      throw new Error('Vehicle failed to wake up');
    } catch (error) {
      this.log.error('Failed to wake vehicle:', error);
      throw error;
    }
  }

  async getVehicleData(vehicleId: string): Promise<any> {
    try {
      const response = await this.axiosInstance.get(`/api/1/vehicles/${vehicleId}`);
      return response.data.response;
    } catch (error) {
      this.log.error('Failed to get vehicle data:', error);
      throw error;
    }
  }

  async startSentryMode(vehicleId: string): Promise<void> {
    try {
      await this.axiosInstance.post(`/api/1/vehicles/${vehicleId}/command/set_sentry_mode`, {
        on: true
      });
      this.log.info('Sentry mode activated');
    } catch (error) {
      this.log.error('Failed to start sentry mode:', error);
    }
  }

  async getCameraStream(vehicleId: string, cameraType: string): Promise<string | null> {
    // Try different possible endpoints and stream formats
    const endpoints = [
      `/api/1/vehicles/${vehicleId}/camera/${cameraType}/stream`,
      `/api/1/vehicles/${vehicleId}/live_camera/${cameraType}`,
      `/api/1/vehicles/${vehicleId}/sentry_mode/camera/${cameraType}`,
      `/api/1/vehicles/${vehicleId}/media/live/${cameraType}`,
    ];

    for (const endpoint of endpoints) {
      try {
        this.log.debug(`Trying camera endpoint: ${endpoint}`);
        const response = await this.axiosInstance.get(endpoint);
        
        if (response.data.stream_url) {
          return response.data.stream_url;
        } else if (response.data.url) {
          return response.data.url;
        } else if (response.data.ws_url) {
          return response.data.ws_url;
        }
      } catch (error) {
        this.log.debug(`Endpoint ${endpoint} failed:`, axios.isAxiosError(error) ? error.response?.status : error);
      }
    }

    // Try WebSocket endpoints
    try {
      const wsEndpoint = `wss://streaming.vn.tesla.com/camera/${vehicleId}/${cameraType}`;
      this.log.debug(`Trying WebSocket endpoint: ${wsEndpoint}`);
      return wsEndpoint;
    } catch (error) {
      this.log.debug('WebSocket endpoint failed');
    }

    return null;
  }
}