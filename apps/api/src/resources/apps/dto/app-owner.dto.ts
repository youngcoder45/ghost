import { ApiProperty } from '@nestjs/swagger';

export class AppOwnerDTO {
  @ApiProperty({ description: 'Username, or organization slug.' })
  login: string;

  @ApiProperty({ enum: ['user', 'organization'] })
  type: 'user' | 'organization';
}
