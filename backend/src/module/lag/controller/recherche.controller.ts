import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RechercheService } from '../service/recherche.service';

@ApiBearerAuth('access-token')
@ApiTags('Recherche')
@Controller('recherche')
export class RechercheController {
    constructor(private readonly recherche: RechercheService) {}

    @Get()
    @ApiOperation({ summary: 'Recherche globale (commandes, clients, produits, projets, événements, bons), tolérante aux fautes, pluriels et tirets' })
    rechercher(@Query('q') q?: string, @Query('limit') limit?: string) {
        const parsed = Math.min(Math.max(parseInt(limit || '6', 10) || 6, 1), 30);
        return this.recherche.rechercher(q || '', parsed);
    }
}
