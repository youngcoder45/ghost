import { ApiProperty } from '@nestjs/swagger';
import {
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class BlameRangeDTO {
  @ApiProperty({ description: 'Commit that last changed these lines.' })
  @IsString()
  sha: string;

  @ApiProperty({
    description: 'First line of the range, 1-based.',
    example: 12,
  })
  @IsInt()
  start: number;

  @ApiProperty({ description: 'Lines in the range.', example: 3 })
  @IsInt()
  count: number;
}

export class BlamePreviousDTO {
  @ApiProperty({ description: "The commit's parent." })
  @IsString()
  sha: string;

  @ApiProperty({
    description:
      'Path of the file in the parent, which differs when the commit renamed it.',
  })
  @IsString()
  path: string;
}

export class BlameCommitDTO {
  @ApiProperty({ description: 'Full commit sha.' })
  @IsString()
  sha: string;

  @ApiProperty({
    description: 'Commit subject, the first line of the message.',
  })
  @IsString()
  subject: string;

  @ApiProperty()
  @IsString()
  authorName: string;

  @ApiProperty()
  @IsString()
  authorEmail: string;

  @ApiProperty({ description: 'Author timestamp, ISO 8601.' })
  @IsISO8601()
  authoredAt: string;

  @ApiProperty({
    type: BlamePreviousDTO,
    nullable: true,
    description:
      'Where to blame next to see the file before this commit changed it. `null` for the commit that added the file.',
  })
  @ValidateNested()
  @Type(() => BlamePreviousDTO)
  @IsOptional()
  previous: BlamePreviousDTO | null;
}

export class GetRepositoryBlameResponseDTO {
  @ApiProperty({
    description:
      'Ref that was read, always fully qualified, or the sha when a commit was asked for.',
    example: 'refs/heads/main',
  })
  @IsString()
  ref: string;

  @ApiProperty({
    description:
      'Commit the ref pointed at, which the blame was read as of. Read the file at this sha to line it up with the ranges.',
  })
  @IsString()
  commit: string;

  @ApiProperty({
    description: 'Normalized path of the file.',
    example: 'src/main.ts',
  })
  @IsString()
  path: string;

  @ApiProperty({
    type: [BlameRangeDTO],
    description:
      'Runs of lines one commit last changed, in file order, covering every line once.',
  })
  @ValidateNested({ each: true })
  @Type(() => BlameRangeDTO)
  ranges: BlameRangeDTO[];

  @ApiProperty({
    type: [BlameCommitDTO],
    description: 'Every commit a range names, once each.',
  })
  @ValidateNested({ each: true })
  @Type(() => BlameCommitDTO)
  commits: BlameCommitDTO[];
}
